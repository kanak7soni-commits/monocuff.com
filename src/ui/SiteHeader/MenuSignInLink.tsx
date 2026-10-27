'use client'

import Link from 'next/link'
import { signInHref } from '@/lib/sign-in'
import { useShopPathname } from '@/ui/SideSwitch/side'

/** "Sign in" in the phone menu: returns to the page the customer was on afterwards. */
export function MenuSignInLink() {
  const pathname = useShopPathname()
  const next = pathname && !pathname.startsWith('/sign-in') ? pathname : null
  return <Link href={signInHref(next)}>Sign in</Link>
}
