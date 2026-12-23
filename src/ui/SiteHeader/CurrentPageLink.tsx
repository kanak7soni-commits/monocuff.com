'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { useShopPathname } from '@/ui/SideSwitch/side'

/**
 * A header link that marks itself as the current page ("Wishlist" on /wishlist, as on the
 * Wishlist board). Reads the path, so render it inside <Suspense>.
 */
export function CurrentPageLink({ href, children, ...rest }: { href: string; children: ReactNode; 'aria-label'?: string }) {
  const pathname = useShopPathname()
  return (
    <Link href={href} aria-current={pathname === href ? 'page' : undefined} {...rest}>
      {children}
    </Link>
  )
}
