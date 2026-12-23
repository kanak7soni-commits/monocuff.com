import { NextResponse, type NextRequest } from 'next/server'
import { ADMIN_SIGN_IN } from '@/lib/admin-paths'
import { STAFF_COOKIE, signOutStaff } from '@/server/admin/session'

/**
 * POST /admin/sign-out, from the header's Sign out (a plain form, not a Server Action): ends this
 * browser's staff session and answers with a full page load of the sign-in page. The office keeps
 * recently visited pages in memory to return to them quickly; a full load clears them, so the next
 * person at a shared computer cannot bring back the previous person's pages.
 *
 * Only a form on this site can sign someone out: a request from another site is refused.
 */
export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin')
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  if (origin) {
    let sameSite = false
    try {
      sameSite = new URL(origin).host === host
    } catch {
      sameSite = false
    }
    if (!sameSite) return new NextResponse('Forbidden', { status: 403 })
  }
  await signOutStaff()
  const response = NextResponse.redirect(new URL(ADMIN_SIGN_IN, request.url), 303)
  response.cookies.delete({ name: STAFF_COOKIE, path: '/' })
  response.headers.set('Cache-Control', 'no-store')
  return response
}
