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
2. Заполните `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY`.
3. Примените `supabase/schema.sql` в проекте Supabase.
