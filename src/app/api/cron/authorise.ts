import 'server-only'

import { createHash, timingSafeEqual } from 'node:crypto'

export type CronAuthorisation = 'ok' | 'not-configured' | 'denied'

/**
 * Checks the `Authorization: Bearer <CRON_SECRET>` header of a scheduled-job request.
 * Refuses everything when no secret is configured. Both sides are hashed before comparing,
 * so the comparison takes the same time whatever the header holds.
 */
export function authoriseCron(authorization: string | null, secret: string | undefined): CronAuthorisation {
  if (!secret) return 'not-configured'
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? '')
  if (!match) return 'denied'
  const given = createHash('sha256').update(match[1]!).digest()
  const expected = createHash('sha256').update(secret).digest()
  return timingSafeEqual(given, expected) ? 'ok' : 'denied'
}

/** JSON responses for the cron endpoints: never cached, never indexed. */
export function cronResponse(body: Record<string, unknown>, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers },
  })
}
