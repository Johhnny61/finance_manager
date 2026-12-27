import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseBankNotification } from '../../supabase/functions/_shared/bankNotification.ts'
import {
  computeAvailableBalance,
  computeExpenseTotal,
  computeIncomeTotal,
  computeLatestBankBalance,
  findSavingsMatch,
  isBlockedOutflowPattern,
  outflowPatternMatches,
  planSavingsAutomation,
  sanitizeOutflowPattern,
  type AutomationGoal,
  type AutomationTransaction,
  type SavingsTopupIntent,
} from '../../supabase/functions/_shared/savingsAutomation.ts'
import {
  computeLatestBankBalance as computeClientLatestBankBalance,
  computeTotalBalance as computeClientTotalBalance,
  countsInAvailableBalance as clientCountsInAvailableBalance,
  countsInExpense as clientCountsInExpense,
  countsInIncome as clientCountsInIncome,
  isBankBalanceSnapshotCandidate as clientIsBankBalanceSnapshotCandidate,
} from '../shared/lib/transactionRules.ts'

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

test('Стоп-лист: «QR» не матчится как шаблон исходящего перевода', () => {
  assert.equal(isBlockedOutflowPattern('QR'), true)
  assert.equal(sanitizeOutflowPattern('QR'), null)

  const goal: AutomationGoal = {
    id: 'goal-qr',
    title: 'Отпуск',
    storage_bank: 'bakai',
    topup_bank: 'mbank',
    match_card_mask: '4714***2633',
    match_outflow_pattern: 'QR',
    calibration_status: 'active',
  }
  const outgoing = pushToTransaction(
    'MBANK\nMB QR Pay dt: 120 KGS\nCard: *1871\nBalance: 880 KGS',
    'qr-out',
    '2026-12-17T10:00:00Z',
  )
  assert.equal(outgoing.kind, 'expense')
  assert.equal(outflowPatternMatches('QR', outgoing), false)
  assert.equal(
    findSavingsMatch(outgoing, [goal], [], [], Date.parse('2026-12-17T10:00:00Z')),
    null,
  )
  assert.equal(
    planSavingsAutomation({
      transaction: outgoing,
      goals: [goal],
      nearbyTransactions: [],
      nowMs: Date.parse('2026-12-17T10:00:00Z'),
    }),
    null,
  )
})

test('Гонка B→A: исходящий с intent — 0 пушей, 1 deposit, MBANK уменьшается, Bakai не меняется', () => {
  const goal: AutomationGoal = {
    id: 'goal-race',
    title: 'Отпуск',
    storage_bank: 'bakai',
    topup_bank: 'mbank',
    match_card_mask: '4714***2633',
    match_outflow_pattern: null,
    calibration_status: 'active',
  }
  const now = Date.parse('2026-12-17T10:05:00Z')
  const priorTime = new Date(now - 60 * 60 * 1000).toISOString()
  const priorMbank: AutomationTransaction = {
    id: 'prior-mbank',
    kind: 'expense',
    amount: 100,
    bank: 'mbank',
    card_mask: '*1871',
    status: 'posted',
    balance: 129.79,
    category_name: 'Продукты',
    is_reviewed: true,
    occurred_at: priorTime,
    created_at: priorTime,
  }
  const priorBakai: AutomationTransaction = {
    id: 'prior-bakai',
    kind: 'expense',
    amount: 100,
    bank: 'bakai',
    card_mask: '4714***2633',
    status: 'posted',
    balance: 5000,
    category_name: 'Продукты',
    is_reviewed: true,
    occurred_at: priorTime,
    created_at: priorTime,
  }
  const intent: SavingsTopupIntent = {
    id: 'intent-1',
    goal_id: goal.id,
    topup_bank: 'mbank',
    amount: 10,
    created_at: new Date(now - 10_000).toISOString(),
    expires_at: new Date(now + 5 * 60 * 1000).toISOString(),
  }
  const outgoing: AutomationTransaction = {
    ...pushToTransaction(
      'Purchase : 10 KGS\nПеревод по QR\nCard : *1871\nAvailable balance: 119,79 KGS',
      'race-outgoing',
      new Date(now).toISOString(),
    ),
    bank: 'mbank',
  }
  assert.equal(outgoing.kind, 'expense')
  assert.equal(outgoing.amount, 10)
  assert.equal(outgoing.balance, 119.79)
  assert.equal(outgoing.card_mask, '*1871')

  const outgoingPlan = planSavingsAutomation({
    transaction: outgoing,
    goals: [goal],
    nearbyTransactions: [priorMbank, priorBakai],
    intents: [intent],
    nowMs: now,
  })
  assert.ok(outgoingPlan)
  assert.equal(outgoingPlan.role, 'topup')
  assert.equal(outgoingPlan.consumeIntentId, 'intent-1')
  assert.equal(outgoingPlan.createDeposit, false)
  assert.equal(outgoingPlan.patch.savings_goal_id, goal.id)
  assert.equal(outgoingPlan.patch.category_name, 'Копилка')
  assert.equal(outgoingPlan.patch.exclude_from_bank_balance, false)

  // category_name='Копилка' и savings_goal_id подавляют push «Выберите категорию» (0 пушей).
  const suppressesCategoryPush = (transaction: AutomationTransaction): boolean =>
    Boolean(transaction.savings_goal_id) ||
    (transaction.category_name ?? '').trim().toLowerCase() === 'копилка'
  const appliedOutgoing: AutomationTransaction = { ...outgoing, ...outgoingPlan.patch }
  assert.equal(suppressesCategoryPush(appliedOutgoing), true)
  assert.equal(suppressesCategoryPush(outgoing), false)

  let deposits = outgoingPlan.createDeposit ? 1 : 0
  const afterOutgoing = [priorMbank, priorBakai, appliedOutgoing]
  assert.equal(computeLatestBankBalance(afterOutgoing, 'mbank'), 119.79)
  assert.equal(computeLatestBankBalance(afterOutgoing, 'bakai'), 5000)
  assert.equal(deposits, 0)

  const incoming = pushToTransaction(
    storagePush('bakai'),
    'race-incoming',
    new Date(now + 5000).toISOString(),
  )
  const incomingPlan = planSavingsAutomation({
    transaction: incoming,
    goals: [goal],
    nearbyTransactions: afterOutgoing,
    intents: [],
    nowMs: now + 5000,
  })
  assert.ok(incomingPlan)
  assert.equal(incomingPlan.role, 'storage')
  assert.equal(incomingPlan.createDeposit, true)
  assert.equal(incomingPlan.depositAmount, 10)
  assert.equal(incomingPlan.clearBalance, true)
  assert.equal(incomingPlan.consumeIntentId, null)
  assert.equal(incomingPlan.patch.savings_goal_id, goal.id)
  assert.equal(incomingPlan.patch.category_name, 'Копилка')
  assert.equal(incomingPlan.patch.exclude_from_bank_balance, true)
  if (incomingPlan.createDeposit) {
    deposits += 1
  }

  const appliedIncoming: AutomationTransaction = {
    ...incoming,
    ...incomingPlan.patch,
    balance: incomingPlan.clearBalance ? null : incoming.balance,
  }
  assert.equal(suppressesCategoryPush(appliedIncoming), true)
  const afterIncoming = [...afterOutgoing, appliedIncoming]
  assert.equal(deposits, 1)
  assert.equal(computeLatestBankBalance(afterIncoming, 'mbank'), 119.79)
  assert.equal(computeLatestBankBalance(afterIncoming, 'bakai'), 5000)
})

test('Единый расчёт баланса: snapshot + поздние balance=null, exclude/declined, out-of-order occurred_at', () => {
  const cast = <T extends readonly AutomationTransaction[]>(rows: T) =>
    rows as unknown as Parameters<typeof computeClientLatestBankBalance>[0]
  const rows: AutomationTransaction[] = [
    {
      id: 'late-null',
      kind: 'expense',
      amount: 50,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      source: 'bank_push',
      category_name: 'Продукты',
      is_reviewed: false,
      occurred_at: '2026-12-17T12:00:00Z',
      created_at: '2026-12-17T12:00:00Z',
    },
    {
      id: 'late-income',
      kind: 'income',
      amount: 20,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      source: 'bank_push',
      category_name: 'Продукты',
      is_reviewed: false,
      occurred_at: '2026-12-17T12:30:00Z',
      created_at: '2026-12-17T12:30:00Z',
    },
    {
      id: 'declined-newer',
      kind: 'expense',
      amount: 999,
      bank: 'mbank',
      status: 'declined',
      balance: 1,
      source: 'bank_push',
      category_name: 'Продукты',
      is_reviewed: false,
      occurred_at: '2026-12-17T14:00:00Z',
      created_at: '2026-12-17T14:00:00Z',
    },
    {
      id: 'excluded-newer',
      kind: 'expense',
      amount: 777,
      bank: 'mbank',
      status: 'posted',
      balance: 2,
      exclude_from_bank_balance: true,
      source: 'bank_push',
      category_name: 'Копилка',
      is_reviewed: true,
      occurred_at: '2026-12-17T14:30:00Z',
      created_at: '2026-12-17T14:30:00Z',
    },
    {
      id: 'before-snapshot-null',
      kind: 'expense',
      amount: 30,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      source: 'bank_push',
      category_name: 'Продукты',
      is_reviewed: false,
      occurred_at: '2026-12-17T10:30:00Z',
      created_at: '2026-12-17T10:30:00Z',
    },
    {
      id: 'snapshot-latest',
      kind: 'expense',
      amount: 100,
      bank: 'mbank',
      status: 'posted',
      balance: 900,
      source: 'bank_push',
      category_name: 'Продукты',
      is_reviewed: false,
      occurred_at: '2026-12-17T11:00:00Z',
      created_at: '2026-12-17T11:00:00Z',
    },
    {
      id: 'snapshot-older',
      kind: 'expense',
      amount: 100,
      bank: 'mbank',
      status: 'posted',
      balance: 1000,
      source: 'bank_push',
      category_name: 'Продукты',
      is_reviewed: false,
      occurred_at: '2026-12-17T10:00:00Z',
      created_at: '2026-12-17T10:00:00Z',
    },
    {
      id: 'bakai-snapshot',
      kind: 'expense',
      amount: 100,
      bank: 'bakai',
      status: 'posted',
      balance: 500,
      source: 'bank_push',
      category_name: 'Продукты',
      is_reviewed: true,
      occurred_at: '2026-12-17T09:00:00Z',
      created_at: '2026-12-17T09:00:00Z',
    },
  ]

  // 900 (последний snapshot по occurred_at) - 50 + 20 = 870.
  // Более поздние declined/exclude и null до snapshot игнорируются.
  assert.equal(computeLatestBankBalance(rows, 'mbank'), 870)
  assert.equal(computeClientLatestBankBalance(cast(rows), 'mbank'), 870)
  assert.equal(computeClientTotalBalance(cast(rows)), 1370)
})

test('Единый расчёт баланса: fallback без snapshot и tie-break created_at/id', () => {
  const cast = <T extends readonly AutomationTransaction[]>(rows: T) =>
    rows as unknown as Parameters<typeof computeClientLatestBankBalance>[0]
  const fallbackRows: AutomationTransaction[] = [
    {
      id: 'f1',
      kind: 'income',
      amount: 100,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-17T10:00:00Z',
      created_at: '2026-12-17T10:00:00Z',
    },
    {
      id: 'f2',
      kind: 'expense',
      amount: 30,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-17T11:00:00Z',
      created_at: '2026-12-17T11:00:00Z',
    },
    {
      id: 'f3',
      kind: 'expense',
      amount: 999,
      bank: 'mbank',
      status: 'declined',
      balance: null,
      occurred_at: '2026-12-17T12:00:00Z',
      created_at: '2026-12-17T12:00:00Z',
    },
    {
      id: 'f4',
      kind: 'expense',
      amount: 777,
      bank: 'mbank',
      status: 'posted',
      exclude_from_bank_balance: true,
      balance: null,
      occurred_at: '2026-12-17T12:00:00Z',
      created_at: '2026-12-17T12:00:00Z',
    },
  ]
  assert.equal(computeLatestBankBalance(fallbackRows, 'mbank'), 70)
  assert.equal(computeClientLatestBankBalance(cast(fallbackRows), 'mbank'), 70)

  const tieRows: AutomationTransaction[] = [
    {
      id: 'tie-a',
      kind: 'expense',
      amount: 10,
      bank: 'mbank',
      status: 'posted',
      balance: 900,
      occurred_at: '2026-12-17T11:00:00Z',
      created_at: '2026-12-17T11:00:00Z',
    },
    {
      id: 'tie-b',
      kind: 'expense',
      amount: 10,
      bank: 'mbank',
      status: 'posted',
      balance: 850,
      occurred_at: '2026-12-17T11:00:00Z',
      created_at: '2026-12-17T12:00:00Z',
    },
    {
      id: 'tie-c',
      kind: 'expense',
      amount: 10,
      bank: 'mbank',
      status: 'posted',
      balance: 800,
      occurred_at: '2026-12-17T11:00:00Z',
      created_at: '2026-12-17T12:00:00Z',
    },
  ]
  assert.equal(computeLatestBankBalance(tieRows, 'mbank'), 800)
  assert.equal(computeClientLatestBankBalance(cast(tieRows), 'mbank'), 800)
})

test('Реальный срез: mbank 119.79 + bakai 0 без bank=null и exclude=true', () => {
  const rows: Parameters<typeof computeClientLatestBankBalance>[0] = [
    {
      id: 'mbank-snapshot',
      kind: 'expense',
      amount: 10,
      bank: 'mbank',
      status: 'posted',
      balance: 119.79,
      exclude_from_bank_balance: false,
      occurred_at: '2026-12-17T15:14:57Z',
      created_at: '2026-12-17T15:14:57Z',
    },
    {
      id: 'mbank-earlier-null',
      kind: 'income',
      amount: 10,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      exclude_from_bank_balance: false,
      occurred_at: '2026-12-17T14:00:00Z',
      created_at: '2026-12-17T14:00:00Z',
    },
    {
      id: 'bakai-snapshot',
      kind: 'expense',
      amount: 1,
      bank: 'bakai',
      status: 'posted',
      balance: 0,
      exclude_from_bank_balance: false,
      occurred_at: '2026-12-17T08:44:42Z',
      created_at: '2026-12-17T08:44:42Z',
    },
    {
      id: 'bakai-excluded',
      kind: 'income',
      amount: 20,
      bank: 'bakai',
      status: 'posted',
      balance: 20,
      exclude_from_bank_balance: true,
      occurred_at: '2026-12-17T15:14:59Z',
      created_at: '2026-12-17T15:14:59Z',
    },
    {
      id: 'old-bank-null',
      kind: 'expense',
      amount: 18,
      bank: null,
      status: 'posted',
      balance: null,
      exclude_from_bank_balance: false,
      occurred_at: '2026-12-16T10:00:00Z',
      created_at: '2026-12-16T10:00:00Z',
    },
  ]

  assert.equal(computeClientLatestBankBalance(rows, 'mbank'), 119.79)
  assert.equal(computeClientLatestBankBalance(rows, 'bakai'), 0)
  assert.equal(computeClientTotalBalance(rows), 119.79)
  // При наличии снимка initial_balance не добавляется.
  assert.equal(computeClientTotalBalance(rows, 500), 119.79)
})

test('Баланс: поздняя операция balance=null после snapshot, declined игнорируется', () => {
  const rows: Parameters<typeof computeClientLatestBankBalance>[0] = [
    {
      id: 'snapshot',
      kind: 'expense',
      amount: 10,
      bank: 'mbank',
      status: 'posted',
      balance: 100,
      occurred_at: '2026-12-17T10:00:00Z',
      created_at: '2026-12-17T10:00:00Z',
    },
    {
      id: 'late-expense-null',
      kind: 'expense',
      amount: 10.5,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-17T11:00:00Z',
      created_at: '2026-12-17T11:00:00Z',
    },
    {
      id: 'late-income-null',
      kind: 'income',
      amount: 5.25,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-17T11:30:00Z',
      created_at: '2026-12-17T11:30:00Z',
    },
    {
      id: 'declined-balance',
      kind: 'expense',
      amount: 999,
      bank: 'mbank',
      status: 'declined',
      balance: 1,
      occurred_at: '2026-12-17T12:00:00Z',
      created_at: '2026-12-17T12:00:00Z',
    },
    {
      id: 'declined-null',
      kind: 'expense',
      amount: 50,
      bank: 'mbank',
      status: 'declined',
      balance: null,
      occurred_at: '2026-12-17T12:30:00Z',
      created_at: '2026-12-17T12:30:00Z',
    },
    {
      id: 'excluded-null',
      kind: 'expense',
      amount: 70,
      bank: 'mbank',
      status: 'posted',
      exclude_from_bank_balance: true,
      balance: null,
      occurred_at: '2026-12-17T12:40:00Z',
      created_at: '2026-12-17T12:40:00Z',
    },
  ]

  assert.equal(computeClientLatestBankBalance(rows, 'mbank'), 94.75)
  assert.equal(computeClientTotalBalance(rows), 94.75)
})

test('Баланс: out-of-order occurred_at не ломает выбор snapshot и поздних null', () => {
  const rows: Parameters<typeof computeClientLatestBankBalance>[0] = [
    {
      id: 'newer-null',
      kind: 'expense',
      amount: 25,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-17T13:00:00Z',
      created_at: '2026-12-17T13:00:00Z',
    },
    {
      id: 'older-snapshot',
      kind: 'expense',
      amount: 10,
      bank: 'mbank',
      status: 'posted',
      balance: 500,
      occurred_at: '2026-12-17T10:00:00Z',
      created_at: '2026-12-17T10:00:00Z',
    },
    {
      id: 'latest-snapshot',
      kind: 'expense',
      amount: 10,
      bank: 'mbank',
      status: 'posted',
      balance: 200,
      occurred_at: '2026-12-17T12:00:00Z',
      created_at: '2026-12-17T12:00:00Z',
    },
    {
      id: 'null-before-latest-snapshot',
      kind: 'income',
      amount: 999,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-17T11:00:00Z',
      created_at: '2026-12-17T11:00:00Z',
    },
  ]

  assert.equal(computeClientLatestBankBalance(rows, 'mbank'), 175)
  assert.equal(computeClientTotalBalance(rows), 175)
})

test('Fallback ВСЕ БАНКИ без snapshot: initial_balance + income - expense', () => {
  const rows: Parameters<typeof computeClientLatestBankBalance>[0] = [
    {
      id: 'income-null',
      kind: 'income',
      amount: 100,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-17T10:00:00Z',
      created_at: '2026-12-17T10:00:00Z',
    },
    {
      id: 'expense-null',
      kind: 'expense',
      amount: 30,
      bank: 'mbank',
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-17T11:00:00Z',
      created_at: '2026-12-17T11:00:00Z',
    },
    {
      id: 'old-null',
      kind: 'expense',
      amount: 18,
      bank: null,
      status: 'posted',
      balance: null,
      occurred_at: '2026-12-16T10:00:00Z',
      created_at: '2026-12-16T10:00:00Z',
    },
  ]

  assert.equal(computeClientTotalBalance(rows, 50), 102)
})

test('status=undefined учитывается как posted во всех правилах баланса и отчётов', () => {
  type ClientTx = Parameters<typeof computeClientLatestBankBalance>[0][number]
  const txIncome: ClientTx = {
    id: 'u-inc',
    kind: 'income',
    amount: 200,
    bank: 'mbank',
    balance: 1200,
    occurred_at: '2026-12-17T10:00:00Z',
    created_at: '2026-12-17T10:00:00Z',
  }
  const txExpense: ClientTx = {
    id: 'u-exp',
    kind: 'expense',
    amount: 50,
    bank: 'mbank',
    balance: null,
    occurred_at: '2026-12-17T11:00:00Z',
    created_at: '2026-12-17T11:00:00Z',
  }
  const txDeclined: ClientTx = {
    id: 'u-dec',
    kind: 'expense',
    amount: 999,
    bank: 'mbank',
    status: 'declined',
    balance: 1,
    occurred_at: '2026-12-17T12:00:00Z',
    created_at: '2026-12-17T12:00:00Z',
  }

  assert.equal(clientCountsInIncome(txIncome), true)
  assert.equal(clientCountsInExpense(txExpense), true)
  assert.equal(clientCountsInExpense(txDeclined), false)
  assert.equal(clientCountsInAvailableBalance(txIncome), true)
  assert.equal(clientCountsInAvailableBalance(txExpense), true)
  assert.equal(clientCountsInAvailableBalance(txDeclined), false)
  assert.equal(clientIsBankBalanceSnapshotCandidate(txIncome), true)
  assert.equal(clientIsBankBalanceSnapshotCandidate(txDeclined), false)
  assert.equal(computeClientLatestBankBalance([txIncome, txExpense, txDeclined], 'mbank'), 1150)
  assert.equal(computeClientTotalBalance([txIncome, txExpense, txDeclined]), 1150)
})
