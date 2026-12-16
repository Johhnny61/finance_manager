const DEFAULT_BANK_PUSH_SHORTCUT_URL =
  'https://www.icloud.com/shortcuts/8cc39325bd53434090f174bc1b93fb4d'
const DEFAULT_APPLE_WALLET_SHORTCUT_URL =
  'https://www.icloud.com/shortcuts/22c164b00fe04eabb2a6c09ed44b6ab7'

export const BANK_PUSH_SHORTCUT_URL =
  import.meta.env.VITE_BANK_SHORTCUT_URL?.trim() || DEFAULT_BANK_PUSH_SHORTCUT_URL

export const APPLE_WALLET_SHORTCUT_URL =
  import.meta.env.VITE_WALLET_SHORTCUT_URL?.trim() || DEFAULT_APPLE_WALLET_SHORTCUT_URL
