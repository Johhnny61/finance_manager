# Финансы

PWA для учёта личных финансов: React 19, TypeScript (strict), Vite, Tailwind CSS, Supabase, Lucide.

## Запуск

```bash
npm install
npm run dev
```

Без `VITE_SUPABASE_URL` приложение работает в **demo-режиме** на `localStorage` с моковыми данными.

## Тестовый режим

Чтобы входить без Telegram под тестовым пользователем (`test_user`, telegram_id `999000001`), добавьте в `.env`:

```bash
VITE_TEST_MODE=true
VITE_TEST_PASSWORD=<пароль тестового пользователя>
```

При старте приложение само выполнит вход под тестовым пользователем и сразу откроет главную — экран логина и локальный PIN не показываются. Чтобы выключить режим, поставьте `VITE_TEST_MODE=false` (или удалите строку) и перезапустите dev-сервер.

Email по умолчанию — `tg_999000001@telegram.local`, при необходимости его можно переопределить через `VITE_TEST_EMAIL`. Пароль в репозиторий не коммитится: он задаётся только в локальном `.env`.

Не включайте тестовый режим в продакшен-сборке.

## Supabase

1. Создайте `.env` в корне проекта (пример переменных — в README и `src/vite-env.d.ts`).
2. Заполните `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` и `VITE_IOS_SHORTCUT_URL` (ссылка на шорткат MBANK для iPhone).
3. Примените `supabase/schema.sql` в проекте Supabase.
4. Примените миграции из `supabase/migrations` (`profiles`, поля `transactions` для импорта, `categories.user_id` для realtime, `telegram_login_sessions` для входа по deep link, `category_rules` для «Умной памяти»).

## Telegram Edge Functions

```bash
supabase secrets set TELEGRAM_BOT_TOKEN=<токен бота> TELEGRAM_BOT_USERNAME=<имя бота без @> APP_URL=https://<домен приложения> TELEGRAM_WEBHOOK_SECRET=<секрет>
supabase functions deploy auth-telegram
supabase functions deploy telegram-webhook
supabase functions deploy ingest-transaction
```

```bash
curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://<project-ref>.supabase.co/functions/v1/telegram-webhook","secret_token":"<TELEGRAM_WEBHOOK_SECRET>"}'
```

`supabase/config.toml` отключает стандартную JWT-проверку для этих функций: `auth-telegram` проверяет `initData` из Mini App, `telegram-webhook` — заголовок `X-Telegram-Bot-Api-Secret-Token`, `ingest-transaction` — `ingest_token` профиля (или обычный Supabase access token).

В проекте Supabase должен быть включён провайдер **Email** (Authentication → Providers): сессия выдаётся через `admin.generateLink` + `verifyOtp`, письма при этом не отправляются. Срок жизни `auth_date` по умолчанию 24 часа, его можно изменить секретом `TELEGRAM_AUTH_MAX_AGE_SECONDS`. Для Mini App укажите URL приложения в настройках бота.

### `POST /functions/v1/auth-telegram`

- `{ "initData": "..." }` — автоматический вход из Telegram Mini App. Возвращает `access_token`, `refresh_token`, `session` и `profile` (включая `ingest_token`).
- `{ "action": "init_link" }` — создаёт одноразовую ссылку входа и возвращает `{ "token", "botUrl" }`.
- `{ "action": "poll_link", "token": "..." }` — проверяет статус ссылки. После подтверждения в боте возвращает `access_token` и `refresh_token` и помечает ссылку использованной.

### `POST /functions/v1/telegram-webhook`

Обрабатывает `/start auth_<token>` от Telegram: создаёт или находит пользователя, сохраняет сессию в `telegram_login_sessions` и отправляет в бот кнопку `Открыть приложение` на `${APP_URL}/login?token=<token>`.

### `POST /functions/v1/ingest-transaction`

Авторизация: `Authorization: Bearer <ingest_token>` или `x-ingest-token: <ingest_token>`.

```json
{ "type": "expense", "amount": 450, "currency": "KGS", "category_name": "Кафе", "comment": "Кофе", "source": "manual", "occurred_at": "2026-12-15T10:00:00Z" }
```

Или сырой текст уведомления:

```json
{ "raw_text": "Оплата 450 сом, кафе", "source": "notification" }
```

Банковский push (`source: "bank_push"`): можно передать `raw_text` (прежний формат) либо поля push-уведомления `app`, `title`, `body`. Если `raw_text` не передан, он собирается из `title` и `body` через перенос строки. Банк определяется по `app` (`MBANK`, `Bakai Bank`, `Optima Bank`, `Simba`, `simbank`), а если `app` не указан — по сигнатурам в тексте.

```json
{ "source": "bank_push", "app": "MBANK", "title": "MBANK", "body": "Оплата 450.00 KGS в GLOBUS. Баланс: 12 345.67 KGS" }
```

Regex-парсер извлекает сумму, тип (`income` / `expense`), мерчанта или ФИО отправителя/получателя и баланс. В ответе `parsed` содержит `bank`, `balance` и `merchant_name`; эти поля также сохраняются в `transactions.bank`, `transactions.balance` и `transactions.merchant_name`.

## Быстрый ввод текстом и голосом

Edge Function `parse-transactions` разбирает свободную фразу на несколько операций через Gemini 2.5 Flash. Для неё нужен секрет `GEMINI_API_KEY`:

```bash
supabase secrets set GEMINI_API_KEY=<ключ Google AI Studio>
supabase functions deploy parse-transactions
```

В форме добавления операции откройте вкладку **«Быстро текстом / голосом»**, введите или продиктуйте фразу (например, «Такси 250, кофе 180 и вчера дал Бахе 1000») и нажмите «Распознать». Без Supabase или при недоступном Gemini используется локальный резервный разбор.

«Умная память» хранит правила в `public.category_rules`: после сохранения операции с комментарием и категорией следующая похожая фраза категоризируется автоматически — и в форме, и в `ingest-transaction`.
