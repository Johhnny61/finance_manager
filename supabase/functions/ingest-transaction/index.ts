// deno-lint-ignore-file no-import-prefix

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { HttpError } from '../_shared/http.ts'
import { getAdminClient as createAdminClient } from '../_shared/supabase.ts'
import {
  planSavingsAutomation,
  type SavingsEffectPlan,
} from '../_shared/savingsAutomation.ts'
import { resolveAppleWalletCategory } from './aiCategorizer.ts'
import {
  buildSelectableNames,
  detectCategoryByKeywords,
  findCategoryByName,
  findRuleCategory,
  learnCategoryRule,
  loadUserCategories,
} from './categories.ts'
import {
  claimTransactionFallback,
  claimTransactionViaRpc,
  finalizeMergedTransaction,
} from './claimTransaction.ts'
import { maybeNotifyDebtRepayment } from './debtNotify.ts'
import {
  buildTransaction,
  limitText,
  normalizeType,
  optionalString,
  readJson,
  resolveUserId,
} from './parseBody.ts'
import { maybeSendPush } from './pushNotify.ts'
import {
  applySavingsOutcome,
  ensureSavingsCategory,
  loadActiveSavingsGoals,
  loadActiveTopupIntents,
  loadNearbyTransactions,
} from './savingsFlow.ts'
import {
  AUTO_CATEGORY_LABEL,
  AUTO_SOURCES,
  corsHeaders,
  isUnsortedCategoryName,
  jsonWithCors,
  type TransactionType,
} from './types.ts'

let adminClient: SupabaseClient | null = null

function getAdminClient(): SupabaseClient {
  if (!adminClient) {
    adminClient = createAdminClient()
  }
  return adminClient
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  // --- GET: получение списка актуальных категорий ---
  if (req.method === 'GET') {
    try {
      const admin = getAdminClient()
      const userId = await resolveUserId(admin, req)
      const url = new URL(req.url)
      const filterType = normalizeType(url.searchParams.get('type') ?? undefined)
      const categories = await loadUserCategories(admin, userId, filterType)
      const selectable = categories.filter((c) => !isUnsortedCategoryName(c.name))

      return jsonWithCors({
        names: buildSelectableNames(categories),
        categories: selectable,
      })
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonWithCors({ error: error.message }, error.status)
      }
      console.error('ingest-transaction GET error', error)
      return jsonWithCors({ error: 'Внутренняя ошибка сервера' }, 500)
    }
  }

  // --- PATCH: обновление категории и комментария уже сохранённой операции ---
  if (req.method === 'PATCH') {
    try {
      const body = await readJson(req)
      const admin = getAdminClient()
      const userId = await resolveUserId(admin, req, body)

      const transactionId =
        optionalString(body.transaction_id, 'transaction_id') ?? optionalString(body.id, 'id')
      if (!transactionId) {
        throw new HttpError(400, 'Поле transaction_id обязательно для PATCH')
      }

      const { data: existingTx, error: fetchError } = await admin
        .from('transactions')
        .select('id, type, comment, category_id, category_name')
        .eq('id', transactionId)
        .eq('user_id', userId)
        .maybeSingle()

      if (fetchError) {
        throw new HttpError(500, `Ошибка поиска транзакции: ${fetchError.message}`)
      }
      if (!existingTx) {
        throw new HttpError(404, 'Транзакция не найдена')
      }

      const txType = (existingTx.type === 'income' ? 'income' : 'expense') as TransactionType
      const newComment =
        body.comment !== undefined
          ? limitText(optionalString(body.comment, 'comment') ?? '', 2000)
          : String(existingTx.comment ?? '')

      const requestedCategory = optionalString(body.category_name, 'category_name')
      const updates: Record<string, unknown> = {
        comment: newComment,
      }

      if (
        requestedCategory &&
        requestedCategory !== AUTO_CATEGORY_LABEL &&
        !isUnsortedCategoryName(requestedCategory)
      ) {
        const userCategories = await loadUserCategories(admin, userId, txType)
        const allUserCategories = await loadUserCategories(admin, userId, null)
        const matched = findCategoryByName(userCategories, allUserCategories, requestedCategory)

        if (matched) {
          updates.category_id = matched.id
          updates.category_name = matched.name
          updates.is_reviewed = true
          // Пользователь подтвердил категорию — она больше не «предложенная ИИ».
          updates.ai_suggested_category = false
          if (newComment && matched.name.toLowerCase() !== 'прочее') {
            await learnCategoryRule(admin, userId, txType, newComment, matched.id)
          }
        }
      } else if (newComment) {
        // Если нажали «✨ Авто», но дописали комментарий «Что это?» — пробуем подобрать по новому комментарию
        const learned = await findRuleCategory(admin, userId, txType, newComment)
        if (learned && !isUnsortedCategoryName(learned.name)) {
          updates.category_id = learned.id
          updates.category_name = learned.name
          updates.is_reviewed = true
          updates.ai_suggested_category = false
        }
      }

      const { data: updatedTx, error: updateError } = await admin
        .from('transactions')
        .update(updates)
        .eq('id', transactionId)
        .eq('user_id', userId)
        .select('*')
        .single()

      if (updateError) {
        throw new HttpError(500, `Не удалось обновить операцию: ${updateError.message}`)
      }

      // Операция отредактирована/категоризирована — уведомление по ней больше не актуально.
      const { error: notificationError } = await admin
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('transaction_id', transactionId)
        .is('read_at', null)

      if (notificationError) {
        console.error(
          'ingest-transaction PATCH: не удалось отметить уведомление прочитанным',
          notificationError.message,
        )
      }

      return jsonWithCors({ transaction: updatedTx }, 200)
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonWithCors({ error: error.message }, error.status)
      }
      console.error('ingest-transaction PATCH error', error)
      return jsonWithCors({ error: 'Внутренняя ошибка сервера' }, 500)
    }
  }

  if (req.method !== 'POST') {
    return jsonWithCors({ error: 'Метод не поддерживается' }, 405)
  }

  // --- POST: первичное мгновенное сохранение операции ---
  try {
    const body = await readJson(req)
    const admin = getAdminClient()
    const userId = await resolveUserId(admin, req, body)
    const { payload, explicitCategoryName, keywordCategory, bankMeta } = buildTransaction(body)
    const isAutoSource = AUTO_SOURCES.has(payload.source)

    if (payload.status === 'declined') {
      payload.category_id = null
      payload.category_name = 'Не разобрано'
      payload.comment = ''
      payload.merchant_name = null
      payload.ai_suggested_category = false
      let declinedTransaction: Record<string, unknown>
      if (isAutoSource) {
        const outcome =
          (await claimTransactionViaRpc(admin, userId, payload, true)) ??
          (await claimTransactionFallback(admin, userId, payload, true))
        declinedTransaction = outcome.transaction
      } else {
        const { data, error } = await admin
          .from('transactions')
          .insert({
            user_id: userId,
            ...payload,
            is_reviewed: true,
          })
          .select('*')
          .single()
        if (error) {
          throw new HttpError(500, `Не удалось сохранить операцию: ${error.message}`)
        }
        declinedTransaction = data as Record<string, unknown>
      }
      return jsonWithCors(
        {
          transaction: declinedTransaction,
          transaction_id: declinedTransaction.id,
        },
        201,
      )
    }

    const userCategories = await loadUserCategories(admin, userId, payload.type)
    const allUserCategories = await loadUserCategories(admin, userId, null)

    let isReviewed = false
    let aiAttemptedMerchant: string | null = null

    if (payload.source === 'apple_wallet') {
      const resolution = await resolveAppleWalletCategory(
        admin,
        userId,
        payload,
        explicitCategoryName,
        userCategories,
        allUserCategories,
      )
      payload.category_id = resolution.categoryId
      payload.category_name = resolution.categoryName
      payload.ai_suggested_category = resolution.aiSuggested
      if (resolution.aiAttempted) {
        aiAttemptedMerchant = payload.merchant_name
      }
      // Пользователь ещё не подтвердил, что это была за покупка.
      isReviewed = false
    } else {
      let isResolved = false

      if (explicitCategoryName) {
        const matched = findCategoryByName(userCategories, allUserCategories, explicitCategoryName)
        if (matched) {
          payload.category_id = matched.id
          payload.category_name = matched.name
          isResolved = true
          if (payload.comment && matched.name.toLowerCase() !== 'прочее') {
            await learnCategoryRule(admin, userId, payload.type, payload.comment, matched.id)
          }
        }
      }

      if (!isResolved) {
        const learnedCategory = await findRuleCategory(admin, userId, payload.type, payload.comment)
        if (learnedCategory && !isUnsortedCategoryName(learnedCategory.name)) {
          payload.category_id = learnedCategory.id
          payload.category_name = learnedCategory.name
          isResolved = true
        }
      }

      if (!isResolved && keywordCategory) {
        const matchedKeywordCat = findCategoryByName(
          userCategories,
          allUserCategories,
          keywordCategory,
        )
        if (matchedKeywordCat) {
          payload.category_id = matchedKeywordCat.id
          payload.category_name = matchedKeywordCat.name
          isResolved = true
        }
      }

      // bank_push: если банк явно передал merchant, пробуем правила/ключевые слова по нему.
      if (!isResolved && payload.source === 'bank_push' && payload.merchant_name) {
        const merchantRule = await findRuleCategory(
          admin,
          userId,
          payload.type,
          payload.merchant_name,
        )
        if (merchantRule && !isUnsortedCategoryName(merchantRule.name)) {
          payload.category_id = merchantRule.id
          payload.category_name = merchantRule.name
          isResolved = true
        } else {
          const merchantKeyword = detectCategoryByKeywords(
            payload.merchant_name.toLowerCase(),
            payload.type,
          )
          if (merchantKeyword) {
            const matchedKeywordCat = findCategoryByName(
              userCategories,
              allUserCategories,
              merchantKeyword,
            )
            if (matchedKeywordCat) {
              payload.category_id = matchedKeywordCat.id
              payload.category_name = matchedKeywordCat.name
              isResolved = true
            }
          }
        }
      }

      if (!isResolved) {
        const unsortedCat =
          findCategoryByName(userCategories, allUserCategories, 'Не разобрано') ??
          findCategoryByName(userCategories, allUserCategories, 'Без категории') ??
          findCategoryByName(userCategories, allUserCategories, 'Прочее')
        if (unsortedCat) {
          payload.category_id = unsortedCat.id
          payload.category_name = unsortedCat.name
        } else {
          payload.category_id = null
          payload.category_name = 'Не разобрано'
        }
      }

      payload.ai_suggested_category = false
      isReviewed = isResolved
    }

    let savingsPlan: SavingsEffectPlan | null = null
    let savingsCategoryId: string | null = null
    if (payload.bank || payload.card_mask) {
      const savingsGoals = await loadActiveSavingsGoals(admin, userId)
      if (savingsGoals.length > 0) {
        const nearbyTransactions = await loadNearbyTransactions(
          admin,
          userId,
          payload.occurred_at,
        )
        const topupIntents = await loadActiveTopupIntents(admin, userId)
        const plan = planSavingsAutomation({
          transaction: {
            type: payload.type,
            amount: payload.amount,
            bank: payload.bank ?? null,
            card_mask: payload.card_mask,
            status: payload.status,
            category_name: payload.category_name,
            comment: payload.comment,
            merchant_name: payload.merchant_name,
            raw_text: payload.raw_text,
            occurred_at: payload.occurred_at,
          },
          goals: savingsGoals,
          nearbyTransactions,
          intents: topupIntents,
        })
        if (plan) {
          const category = await ensureSavingsCategory(admin, userId, allUserCategories)
          savingsCategoryId = category?.id ?? null
          payload.category_id = savingsCategoryId
          payload.category_name = 'Копилка'
          payload.comment = plan.title
          payload.ai_suggested_category = false
          payload.savings_goal_id = plan.goalId
          payload.exclude_from_bank_balance = plan.patch.exclude_from_bank_balance
          if (plan.clearBalance) {
            payload.balance = null
          }
          isReviewed = true
          savingsPlan = plan
        }
      }
    }

    let merged = false
    let transaction: Record<string, unknown>

    if (isAutoSource) {
      const outcome =
        (await claimTransactionViaRpc(admin, userId, payload, isReviewed)) ??
        (await claimTransactionFallback(admin, userId, payload, isReviewed))
      merged = outcome.merged
      transaction = outcome.transaction
    } else {
      const { data, error } = await admin
        .from('transactions')
        .insert({
          user_id: userId,
          ...payload,
          is_reviewed: isReviewed,
        })
        .select('*')
        .single()

      if (error) {
        throw new HttpError(500, `Не удалось сохранить операцию: ${error.message}`)
      }

      transaction = data as Record<string, unknown>
    }

    if (merged) {
      const finalized = await finalizeMergedTransaction(
        admin,
        userId,
        transaction,
        payload,
        userCategories,
        allUserCategories,
        aiAttemptedMerchant,
      )
      if (savingsPlan) {
        await applySavingsOutcome(admin, userId, finalized, savingsPlan, savingsCategoryId)
      }
      // При склейке push не отправляем.
      return jsonWithCors(
        {
          merged: true,
          transaction_id: finalized.id ?? transaction.id,
          transaction: finalized,
        },
        200,
      )
    }

    if (savingsPlan) {
      await applySavingsOutcome(admin, userId, transaction, savingsPlan, savingsCategoryId)
    } else {
      await maybeSendPush(admin, userId, transaction, payload)
      await maybeNotifyDebtRepayment(admin, userId, transaction, payload)
    }

    const response: Record<string, unknown> = {
      transaction,
      transaction_id: transaction.id,
      category_names: buildSelectableNames(userCategories),
    }

    if (payload.raw_text) {
      response.parsed = {
        type: payload.type,
        amount: payload.amount,
        currency: payload.currency,
        category_id: payload.category_id,
        category_name: payload.category_name,
        ...(bankMeta
          ? {
              bank: bankMeta.bank,
              balance: bankMeta.balance,
              merchant_name: payload.merchant_name,
            }
          : {}),
      }
    }

    return jsonWithCors(response, 201)
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonWithCors({ error: error.message }, error.status)
    }

    console.error('ingest-transaction error', error)
    return jsonWithCors({ error: 'Внутренняя ошибка сервера' }, 500)
  }
})
