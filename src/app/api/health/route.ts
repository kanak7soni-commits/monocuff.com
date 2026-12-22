import { sql } from 'drizzle-orm'
import { connection } from 'next/server'
import { db } from '@/server/db/client'

/**
 * GET /api/health: { ok: true } once the host's settings are valid (src/server/env.ts) and the
 * database answers a trivial query. Used by the load balancer, uptime checks and the end-to-end test
 * server. Never cached: `connection()` keeps it out of the build-time prerender, and the response says
 * no-store.
 */
export async function GET() {
  await connection()
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
  try {
    // Read here, so that an invalid setting is an answer and not a page that never finishes.
    await import('@/server/env')
    await db.execute(sql`select 1`)
    return Response.json({ ok: true }, { headers })
  } catch (error) {
    console.error('[health] a setting is invalid or the database does not answer', error)
    return Response.json({ ok: false }, { status: 503, headers })
  }
}
