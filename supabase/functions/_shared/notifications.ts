// deno-lint-ignore-file no-import-prefix
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'

export interface PushNotificationPayload {
  title: string
  body: string
  url: string
  transactionId?: string | null
  kind?: string | null
}

export interface SendPushResult {
  saved: boolean
  deliveredCount: number
}

interface PushSubscriptionRow {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

function getStatusCode(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const statusCode = Number((error as { statusCode?: unknown }).statusCode)
    return Number.isFinite(statusCode) ? statusCode : null
  }
  return null
}

/**
 * Создаёт in-app уведомление и (если настроены VAPID) отправляет Web Push
 * на все подписки пользователя. Никогда не бросает исключение.
 */
export async function sendPushNotification(
  admin: SupabaseClient,
  userId: string,
  payload: PushNotificationPayload,
): Promise<SendPushResult> {
  let saved = false
  let deliveredCount = 0

  try {
    let notificationId: string | null = null

    try {
      if (payload.transactionId) {
        const { error: deleteError } = await admin
          .from('notifications')
          .delete()
          .eq('user_id', userId)
          .eq('transaction_id', payload.transactionId)

        if (deleteError) {
          console.error(
            'sendPushNotification: не удалось удалить старое уведомление операции',
            deleteError.message,
          )
        }
      }

      const { data: inserted, error: insertError } = await admin
        .from('notifications')
        .insert({
          user_id: userId,
          title: payload.title,
          body: payload.body,
          url: payload.url,
          transaction_id: payload.transactionId ?? null,
          kind: payload.kind ?? null,
        })
        .select('id')
        .single()

      if (insertError) {
        console.error('sendPushNotification: не удалось сохранить уведомление', insertError.message)
      } else if (
        inserted &&
        typeof (inserted as { id?: unknown }).id === 'string'
      ) {
        notificationId = (inserted as { id: string }).id
        saved = true
      }
    } catch (error) {
      console.error('sendPushNotification: ошибка сохранения уведомления', error)
    }

    try {
      const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')?.trim()
      const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')?.trim()
      if (!publicKey || !privateKey) {
        return { saved, deliveredCount }
      }

      const { data, error } = await admin
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('user_id', userId)

      if (error) {
        console.error('sendPushNotification: не удалось загрузить подписки', error.message)
        return { saved, deliveredCount }
      }

      const subscriptions = (data ?? []) as PushSubscriptionRow[]
      if (subscriptions.length === 0) {
        return { saved, deliveredCount }
      }

      const subject = Deno.env.get('VAPID_SUBJECT')?.trim() || 'mailto:noreply@example.com'
      webpush.setVapidDetails(subject, publicKey, privateKey)

      const body = JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url,
        data: {
          url: payload.url,
          transactionId: payload.transactionId ?? null,
          kind: payload.kind ?? null,
          notificationId,
        },
      })

      await Promise.all(
        subscriptions.map(async (subscription) => {
          try {
            await webpush.sendNotification(
              {
                endpoint: String(subscription.endpoint),
                keys: {
                  p256dh: String(subscription.p256dh),
                  auth: String(subscription.auth),
                },
              },
              body,
            )
            deliveredCount += 1
          } catch (error) {
            const statusCode = getStatusCode(error)
            if (statusCode === 404 || statusCode === 410) {
              const { error: deleteError } = await admin
                .from('push_subscriptions')
                .delete()
                .eq('id', subscription.id)
              if (deleteError) {
                console.error(
                  'sendPushNotification: не удалось удалить протухшую подписку',
                  deleteError.message,
                )
              }
              return
            }

            console.error('sendPushNotification: ошибка отправки Web Push', statusCode, error)
          }
        }),
      )
    } catch (error) {
      console.error('sendPushNotification: ошибка Web Push', error)
    }
  } catch (error) {
    console.error('sendPushNotification: непредвиденная ошибка', error)
  }

  return { saved, deliveredCount }
}
