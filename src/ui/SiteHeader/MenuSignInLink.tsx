'use client'

import Link from 'next/link'
import { useSyncExternalStore } from 'react'
import { signInHref } from '@/lib/sign-in'
import { useShopPathname } from '@/ui/SideSwitch/side'

const NEVER = () => () => {}

/**
 * "Sign in" in the phone menu: returns to the page the customer was on afterwards. The address is added
 * once the menu is ready in the browser: a customer who had already moved on by then was returned to the
 * page the server had written it for.
 */
export function MenuSignInLink() {
  const pathname = useShopPathname()
  const next = pathname && !pathname.startsWith('/sign-in') ? pathname : null
  const href = useSyncExternalStore(NEVER, () => signInHref(next), () => signInHref(null))
  return <Link href={href}>Sign in</Link>
}
