import { NextResponse, type NextRequest } from 'next/server'

/** The bare address opens the side the shopper last browsed, Women by default. */
export function proxy(request: NextRequest) {
  const side = request.cookies.get('tenter_side')?.value === 'men' ? 'men' : 'women'
  return NextResponse.redirect(new URL(`/${side}`, request.url), 307)
}

export const config = { matcher: '/' }
