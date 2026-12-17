import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseBankNotification } from '../../supabase/functions/_shared/bankNotification.ts'
import {
  computeAvailableBalance,
  computeExpenseTotal,
  computeIncomeTotal,
  computeLatestBankBalance,
  findSavingsMatch,
  planSavingsAutomation,
  type AutomationGoal,
  type AutomationTransaction,
} from '../../supabase/functions/_shared/savingsAutomation.ts'

function pushToTransaction(
  raw: string,
  id: string,
  occurredAt: string,
): AutomationTransaction {
  const parsed = parseBankNotification(raw)
  assert.ok(parsed, raw)
  return {
    id,
    kind: parsed.type,
    amount: parsed.amount,
    bank: parsed.bank,
    card_mask: parsed.cardMask,
    status: parsed.status,
    balance: parsed.balance,
    comment: '',
    merchant_name: parsed.merchantName,
    raw_text: raw,
    is_reviewed: false,
    occurred_at: occurredAt,
    created_at: occurredAt,
    source: 'bank_push',
  }
}

function storagePush(bank: 'bakai' | 'optima'): string {
  const label = bank === 'bakai' ? 'Bakai Bank' : 'Optima Bank'
  return `${label}\n+10 сом\nДоступно: 10.00 KGS\n4714***2633`
}

function topupPush(bank: 'mbank' | 'simbank'): string {
  return bank === 'mbank'
    ? 'MBANK\nPurchase: 10 KGS\nCard: *1871\nBalance: 990 KGS'
    : 'Simbank\n💸 Оплата 10 KGS\nCard *1871\nBalance: 990 KGS'
}

for (const scenario of [
  { storageBank: 'bakai' as const, topupBank: 'mbank' as const },
  { storageBank: 'optima' as const, topupBank: 'simbank' as const },
]) {
  test(`Изоляция баланса копилки: ${scenario.storageBank} + ${scenario.topupBank}`, () => {
    const goal: AutomationGoal = {
      id: 'goal-1',
      title: 'Отпуск',
      storage_bank: scenario.storageBank,
      topup_bank: scenario.topupBank,
      match_card_mask: '4714***2633',
      match_outflow_pattern: null,
      calibration_status: 'active',
    }
    const baseTime = new Date('2026-12-17T10:00:00Z')
    const priorStorage: AutomationTransaction = {
      id: 'storage-prev',
      kind: 'expense',
      amount: 100,
      bank: scenario.storageBank,
      card_mask: '4714***2633',
      status: 'posted',
      balance: 5000,
      category_name: 'Продукты',
      is_reviewed: true,
      occurred_at: new Date(baseTime.getTime() - 60 * 60 * 1000).toISOString(),
    }
    const priorTopup: AutomationTransaction = {
      id: 'topup-prev',
      kind: 'expense',
      amount: 200,
      bank: scenario.topupBank,
      card_mask: '*1871',
      status: 'posted',
      balance: 1000,
      category_name: 'Продукты',
      is_reviewed: true,
      occurred_at: new Date(baseTime.getTime() - 60 * 60 * 1000).toISOString(),
    }
    const pendingOutgoing: AutomationTransaction = {
      id: 'pending-outgoing',
      kind: 'expense',
      amount: 10,
      bank: scenario.topupBank,
      card_mask: '*1871',
      status: 'posted',
      balance: 990,
      category_name: 'Не разобрано',
      is_reviewed: false,
      occurred_at: baseTime.toISOString(),
      created_at: baseTime.toISOString(),
      source: 'bank_push',
    }

    const incoming = pushToTransaction(
      storagePush(scenario.storageBank),
      'incoming-10',
      baseTime.toISOString(),
    )
    assert.equal(incoming.kind, 'income')
    assert.equal(incoming.amount, 10)
    assert.equal(incoming.card_mask, '4714***2633')
    assert.equal(incoming.balance, 10)

    // Пуш «+10 сом, Доступно: 10.00 KGS, 4714***2633» распознан как входящая на копилку.
    const incomingPlan = planSavingsAutomation({
      transaction: incoming,
      goals: [goal],
      nearbyTransactions: [priorStorage, priorTopup, pendingOutgoing],
    })
    assert.ok(incomingPlan)
    assert.equal(incomingPlan.role, 'storage')
    assert.equal(incomingPlan.createDeposit, true)
    assert.equal(incomingPlan.depositAmount, 10)
    assert.equal(incomingPlan.clearBalance, true)
    assert.equal(incomingPlan.patch.exclude_from_bank_balance, true)
    assert.equal(incomingPlan.patch.category_name, 'Копилка')
    assert.equal(incomingPlan.patch.comment, 'Отпуск')
    assert.equal(incomingPlan.patch.is_reviewed, true)
    // Парная неразобранная исходящая в банке-источнике найдена в окне ±3 мин.
    assert.equal(incomingPlan.pairedOutgoingId, 'pending-outgoing')

    const appliedIncoming: AutomationTransaction = {
      ...incoming,
      ...incomingPlan.patch,
      balance: incomingPlan.clearBalance ? null : incoming.balance,
    }

    let currentAmount = 100
    if (incomingPlan.createDeposit) {
      currentAmount += incomingPlan.depositAmount
    }
    // Виртуальный счёт копилки не меняет баланс банка-хранилища и не попадает в «Приходы».
    const afterIncoming = [priorStorage, priorTopup, appliedIncoming]
    assert.equal(computeLatestBankBalance(afterIncoming, scenario.storageBank), 5000)
    assert.equal(computeIncomeTotal(afterIncoming), 0)
    assert.equal(computeAvailableBalance(afterIncoming, 5000 + 1000), 5700)
    assert.equal(currentAmount, 110)

    // Исходящая «-10 сом» с банка-источника уменьшает его баланс, но не Burn Rate.
    const outgoing = pushToTransaction(
      topupPush(scenario.topupBank),
      'outgoing-10',
      new Date(baseTime.getTime() + 1000).toISOString(),
    )
    assert.equal(outgoing.kind, 'expense')
    const outgoingMatch = findSavingsMatch(outgoing, [goal], [...afterIncoming, pendingOutgoing])
    assert.ok(outgoingMatch)
    assert.equal(outgoingMatch.role, 'topup')
    const outgoingPlan = planSavingsAutomation({
      transaction: outgoing,
      goals: [goal],
      nearbyTransactions: [...afterIncoming, pendingOutgoing],
    })
    assert.ok(outgoingPlan)
    assert.equal(outgoingPlan.patch.exclude_from_bank_balance, false)
    assert.equal(outgoingPlan.patch.category_name, 'Копилка')
    assert.equal(outgoingPlan.createDeposit, false)
    assert.equal(outgoingPlan.clearBalance, false)

    const appliedOutgoing: AutomationTransaction = { ...outgoing, ...outgoingPlan.patch }
    const pairedAppliedOutgoing: AutomationTransaction = {
      ...pendingOutgoing,
      ...incomingPlan.patch,
      exclude_from_bank_balance: false,
      balance: pendingOutgoing.balance,
    }
    const afterAll = [priorStorage, priorTopup, appliedIncoming, appliedOutgoing, pairedAppliedOutgoing]
    // Баланс банка-источника уменьшился до 990 (две операции по 10 не задваивают списание).
    assert.equal(computeLatestBankBalance(afterAll, scenario.topupBank), 990)
    // Перевод в копилку не считается расходом в Burn Rate/бюджете.
    assert.equal(computeExpenseTotal(afterAll), 300)
    assert.equal(computeIncomeTotal(afterAll), 0)
    // Повторное пополнение не создаётся.
    assert.equal(currentAmount, 110)
    assert.equal(afterAll.length, 5)
  })
}

test('Исходящая с topup_bank по match_outflow_pattern тоже привязывается к копилке', () => {
  const goal: AutomationGoal = {
    id: 'goal-2',
    title: 'Подушка',
    storage_bank: 'bakai',
    topup_bank: 'mbank',
    match_card_mask: '4714***2633',
    match_outflow_pattern: 'Перевод в копилку',
    calibration_status: 'active',
  }
  const raw = 'MBANK\nПеревод в копилку 10 KGS\nCard *1871\nBalance: 990 KGS'
  const outgoing = pushToTransaction(raw, 'out-pattern', '2026-12-17T10:00:00Z')
  assert.equal(outgoing.kind, 'expense')
  const plan = planSavingsAutomation({ transaction: outgoing, goals: [goal], nearbyTransactions: [] })
  assert.ok(plan)
  assert.equal(plan.role, 'topup')
  assert.equal(plan.patch.savings_goal_id, goal.id)
  assert.equal(plan.patch.exclude_from_bank_balance, false)
  assert.equal(plan.createDeposit, false)
})
