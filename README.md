# Финансы

PWA для учёта личных финансов: React 19, TypeScript (strict), Vite, Tailwind CSS, Supabase, Lucide.

## Запуск

```bash
npm install
npm run dev
```

Без `VITE_SUPABASE_URL` приложение работает в **demo-режиме** на `localStorage` с моковыми данными.

## Supabase

1. Скопируйте `.env.example` в `.env`.
2. Заполните `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` и `VITE_TELEGRAM_BOT_USERNAME` (имя бота без `@`).
3. Примените `supabase/schema.sql` в проекте Supabase.
4. Примените миграции из `supabase/migrations` (`profiles`, поля `transactions` для импорта, `categories.user_id` для realtime).

## Telegram Edge Functions

```bash
supabase secrets set TELEGRAM_BOT_TOKEN=<токен бота>
supabase functions deploy auth-telegram
supabase functions deploy ingest-transaction
```

`supabase/config.toml` отключает стандартную JWT-проверку для обеих функций: `auth-telegram` проверяет подпись Telegram, а `ingest-transaction` — `ingest_token` профиля (или обычный Supabase access token).

В проекте Supabase должен быть включён провайдер **Email** (Authentication → Providers): сессия выдаётся через `admin.generateLink` + `verifyOtp`, письма при этом не отправляются. Срок жизни `auth_date` по умолчанию 24 часа, его можно изменить секретом `TELEGRAM_AUTH_MAX_AGE_SECONDS`. Для Login Widget укажите домен в BotFather (`/setdomain`), для Mini App — URL мини-приложения в настройках бота.

### `POST /functions/v1/auth-telegram`

Принимает `{ "initData": "..." }` из Telegram Mini App или `{ "authData": {...} }` (объект или query-строка) из Telegram Login Widget. Возвращает `access_token`, `refresh_token`, `session` и `profile` (включая `ingest_token`).

### `POST /functions/v1/ingest-transaction`

Авторизация: `Authorization: Bearer <ingest_token>` или `x-ingest-token: <ingest_token>`.

```json
{ "type": "expense", "amount": 450, "currency": "KGS", "category_name": "Кафе", "comment": "Кофе", "source": "manual", "occurred_at": "2026-12-15T10:00:00Z" }
```

Или сырой текст уведомления:

```json
{ "raw_text": "Оплата 450 сом, кафе", "source": "notification" }
```
