/**
 * Карта файла:
 * - список и сохранение правил «Умной памяти» (public.category_rules)
 * - поиск подходящего правила по нормализованному комментарию
 */

import type { MoneyKind } from '@/shared/model/database'
import { normalizePattern, patternMatches } from '@/shared/lib/normalizePattern'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import { DEMO_USER_ID } from '@/shared/api/demoStore'

const DEMO_RULES_KEY = 'finance.demo.categoryRules'

export interface CategoryRule {
  id: string
  user_id: string
  kind: MoneyKind
  pattern: string
  category_id: string
  hits: number
  created_at: string
  updated_at: string
}

function mapRuleRow(row: Record<string, unknown>): CategoryRule {
  // В БД колонка называется `type`; в demo/localStorage могли сохраниться
  // записи как с `type`, так и с `kind`.
  const rawKind = row.type ?? row.kind
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    kind: rawKind === 'income' ? 'income' : 'expense',
    pattern: String(row.pattern ?? ''),
    category_id: String(row.category_id),
    hits: Number(row.hits ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at ?? row.created_at),
  }
}

function readDemoRules(): CategoryRule[] {
  try {
    const raw = localStorage.getItem(DEMO_RULES_KEY)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed
      .filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
      .map(mapRuleRow)
  } catch {
    return []
  }
}

function writeDemoRules(rules: CategoryRule[]): void {
  try {
    localStorage.setItem(DEMO_RULES_KEY, JSON.stringify(rules))
  } catch {
    // localStorage может быть недоступен — правила просто не сохранятся.
  }
}

async function resolveUserId(explicit?: string): Promise<string> {
  if (explicit) {
    return explicit
  }
  return (await getFinanceAdapter().getCurrentUserId()) ?? ''
}

export async function listCategoryRules(userId?: string): Promise<CategoryRule[]> {
  if (!isSupabaseConfigured()) {
    return readDemoRules()
  }

  const resolvedUserId = await resolveUserId(userId)
  if (!resolvedUserId) {
    return []
  }

  const { data, error } = await getSupabaseClient()
    .from('category_rules')
    .select('*')
    .eq('user_id', resolvedUserId)
    .order('updated_at', { ascending: false })
    .limit(500)

  if (error) {
    throw error
  }

  return (data ?? []).map((row) => mapRuleRow(row as Record<string, unknown>))
}

export interface SaveCategoryRuleInput {
  kind: MoneyKind
  comment: string
  categoryId: string | null | undefined
  userId?: string
}

/** Запоминает связку «суть комментария → категория», увеличивая hits при повторе. */
export async function saveCategoryRule(input: SaveCategoryRuleInput): Promise<CategoryRule | null> {
  const pattern = normalizePattern(input.comment)
  if (!pattern || !input.categoryId) {
    return null
  }

  const now = new Date().toISOString()

  if (!isSupabaseConfigured()) {
    const rules = readDemoRules()
    const existing = rules.find(
      (rule) => rule.kind === input.kind && rule.pattern === pattern,
    )
    const next: CategoryRule = existing
      ? {
          ...existing,
          category_id: input.categoryId,
          hits: existing.hits + 1,
          updated_at: now,
        }
      : {
          id: crypto.randomUUID(),
          user_id: DEMO_USER_ID,
          kind: input.kind,
          pattern,
          category_id: input.categoryId,
          hits: 1,
          created_at: now,
          updated_at: now,
        }
    writeDemoRules(existing ? rules.map((rule) => (rule.id === next.id ? next : rule)) : [next, ...rules])
    return next
  }

  const resolvedUserId = await resolveUserId(input.userId)
  if (!resolvedUserId) {
    return null
  }

  const supabase = getSupabaseClient()

  // Атомарный upsert с инкрементом hits (функция из миграции category_rules).
  const { data: rpcData, error: rpcError } = await supabase.rpc('upsert_category_rule', {
    p_type: input.kind,
    p_pattern: pattern,
    p_category_id: input.categoryId,
  })

  const rpcRow = Array.isArray(rpcData) ? rpcData[0] : rpcData
  if (!rpcError && rpcRow && typeof rpcRow === 'object') {
    return mapRuleRow(rpcRow as Record<string, unknown>)
  }

  // Fallback для проекта, где миграция применена, но функция ещё не создана.
  const { data: existing, error: selectError } = await supabase
    .from('category_rules')
    .select('*')
    .eq('user_id', resolvedUserId)
    .eq('type', input.kind)
    .eq('pattern', pattern)
    .maybeSingle()

  if (selectError) {
    throw selectError
  }

  if (existing) {
    const current = mapRuleRow(existing as Record<string, unknown>)
    const { data, error } = await supabase
      .from('category_rules')
      .update({
        category_id: input.categoryId,
        hits: current.hits + 1,
        updated_at: now,
      })
      .eq('id', current.id)
      .select('*')
      .single()

    if (error || !data) {
      throw error ?? new Error('Не удалось обновить правило категоризации')
    }
    return mapRuleRow(data as Record<string, unknown>)
  }

  const { data, error } = await supabase
    .from('category_rules')
    .insert({
      user_id: resolvedUserId,
      type: input.kind,
      pattern,
      category_id: input.categoryId,
      hits: 1,
    })
    .select('*')
    .single()

  if (error || !data) {
    throw error ?? new Error('Не удалось сохранить правило категоризации')
  }

  return mapRuleRow(data as Record<string, unknown>)
}

/** Самое длинное (самое точное) правило, подходящее под комментарий. */
export function findMatchingRule(
  rules: CategoryRule[],
  kind: MoneyKind,
  comment: string,
): CategoryRule | null {
  const normalized = normalizePattern(comment)
  if (!normalized) {
    return null
  }

  const candidates = rules.filter(
    (rule) => rule.kind === kind && patternMatches(rule.pattern, normalized),
  )
  if (candidates.length === 0) {
    return null
  }

  return (
    candidates.toSorted(
      (a, b) => b.pattern.length - a.pattern.length || b.hits - a.hits,
    )[0] ?? null
  )
}
