import { sql } from 'drizzle-orm'
import { connection } from 'next/server'
import { db } from '@/server/db/client'

/**
 * GET /api/health: { ok: true } once the database answers a trivial query. Used by the load
 * balancer, uptime checks and the end-to-end test server. Never cached: `connection()` keeps it
 * out of the build-time prerender, and the response says no-store.
 */
export async function GET() {
  await connection()
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
  try {
    await db.execute(sql`select 1`)
    return Response.json({ ok: true }, { headers })
  } catch (error) {
    console.error('[health] database check failed', error)
    return Response.json({ ok: false }, { status: 503, headers })
  }
}
