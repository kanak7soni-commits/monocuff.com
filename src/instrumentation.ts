/**
 * Runs once when the server starts, before the first request. The host's settings are read here
 * (src/server/env.ts), so a missing or invalid one stops the start with the reason instead of leaving
 * pages that never finish loading.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('@/server/env')
}
