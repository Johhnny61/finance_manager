/**
 * Карта файла:
 * - digestService.getById — загрузка сохранённого воскресного дайджеста
 */

import { isSupabaseConfigured } from '@/shared/api/env'
import { getSupabaseClient } from '@/shared/api/supabaseClient'
import { getDemoWeeklyDigests } from '@/shared/api/demoStore'
import type { DbWeeklyDigest, WeeklyDigestPayload } from '@/shared/model/database'

function mapDigestRow(row: Record<string, unknown>): DbWeeklyDigest {
  const rawPayload =
    typeof row.payload === 'object' && row.payload !== null && !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : {}
  const payload: WeeklyDigestPayload = {
    period_start: String(rawPayload.period_start ?? row.period_start ?? ''),
    period_end: String(rawPayload.period_end ?? row.period_end ?? ''),
    expense_current: Number(rawPayload.expense_current ?? 0),
    expense_previous: Number(rawPayload.expense_previous ?? 0),
    expense_delta_percent:
      rawPayload.expense_delta_percent === null ||
      rawPayload.expense_delta_percent === undefined
        ? null
        : Number(rawPayload.expense_delta_percent),
    top_category:
      typeof rawPayload.top_category === 'object' && rawPayload.top_category !== null
        ? {
            name: String((rawPayload.top_category as Record<string, unknown>).name ?? ''),
            amount: Number((rawPayload.top_category as Record<string, unknown>).amount ?? 0),
          }
        : null,
    largest_purchase:
      typeof rawPayload.largest_purchase === 'object' && rawPayload.largest_purchase !== null
        ? {
            amount: Number((rawPayload.largest_purchase as Record<string, unknown>).amount ?? 0),
            merchant_name:
              typeof (rawPayload.largest_purchase as Record<string, unknown>).merchant_name ===
              'string'
                ? String((rawPayload.largest_purchase as Record<string, unknown>).merchant_name)
                : null,
            category_name:
              typeof (rawPayload.largest_purchase as Record<string, unknown>).category_name ===
              'string'
                ? String((rawPayload.largest_purchase as Record<string, unknown>).category_name)
                : null,
            comment: String(
              (rawPayload.largest_purchase as Record<string, unknown>).comment ?? '',
            ),
            occurred_at: String(
              (rawPayload.largest_purchase as Record<string, unknown>).occurred_at ?? '',
            ),
          }
        : null,
    uncategorized_count: Number(rawPayload.uncategorized_count ?? 0),
    generated_at:
      typeof rawPayload.generated_at === 'string' ? rawPayload.generated_at : undefined,
  }
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    period_start: String(row.period_start ?? payload.period_start),
    period_end: String(row.period_end ?? payload.period_end),
    payload,
    created_at: String(row.created_at ?? new Date().toISOString()),
  }
}

export const digestService = {
  async getById(id: string): Promise<DbWeeklyDigest | null> {
    if (!isSupabaseConfigured()) {
      const row = getDemoWeeklyDigests().find((digest) => digest.id === id)
      return row ?? null
    }
    const { data, error } = await getSupabaseClient()
      .from('weekly_digests')
      .select('*')
      .eq('id', id)
      .maybeSingle()
    if (error) {
      throw error
    }
    return data ? mapDigestRow(data as Record<string, unknown>) : null
  },
}
