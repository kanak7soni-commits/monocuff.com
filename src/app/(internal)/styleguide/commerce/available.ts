/**
 * The commerce style guide is a development aid. It is served by `next dev`, and by a local test
 * build (the end-to-end suite runs `next build && next start` with the test payment gateway on
 * localhost); a deployed store, with its own address, never serves it.
 */
export function commerceStyleguideAvailable(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV !== 'production') return true
  const site = env.SITE_URL ?? ''
  return env.PAYMENT_PROVIDER === 'test' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(site)
}
