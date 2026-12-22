import { connection } from 'next/server'
import { DRAWN_FAVICON } from '@/lib/metadata'
import { getSettings } from '@/server/site'

/**
 * GET /favicon.ico, which browsers and search engines ask for without being told of it: the store's
 * own icon (Settings, Store details), else the drawn mark. The pages link to the same files
 * (`siteIcons`, src/lib/metadata.ts).
 */
export async function GET(): Promise<Response> {
  await connection()
  const { icon } = (await getSettings()).store
  return new Response(null, { status: 307, headers: { Location: icon?.tab ?? DRAWN_FAVICON, 'Cache-Control': 'public, max-age=3600' } })
}
