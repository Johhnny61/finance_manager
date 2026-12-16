export interface AppNotification {
  id: string
  user_id: string
  title: string
  body: string
  url: string
  transaction_id: string | null
  kind: string | null
  read_at: string | null
  created_at: string
}
