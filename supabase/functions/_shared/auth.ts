// deno-lint-ignore-file no-import-prefix

export function safeEqual(left: string, right: string): boolean {
  if (left.length === 0 || right.length === 0 || left.length !== right.length) {
    return false
  }
  let diff = 0
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return diff === 0
}

/** Доступ только по Authorization: Bearer CRON_SECRET или SUPABASE_SERVICE_ROLE_KEY. */
export function isCronOrServiceAuthorized(req: Request): boolean {
  const header = req.headers.get('authorization')?.trim() ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  const token = match?.[1]?.trim() ?? ''
  if (!token) {
    return false
  }
  const secrets = [Deno.env.get('CRON_SECRET'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')]
    .map((value) => value?.trim() ?? '')
    .filter((value) => value.length > 0)
  return secrets.some((secret) => safeEqual(token, secret))
}
