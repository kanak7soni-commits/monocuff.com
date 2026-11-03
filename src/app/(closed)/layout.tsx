import type { ReactNode } from 'react'
import { ShopFrame } from '@/ui/ShopFrame'

/**
 * The closed-side page's frame (spec/SIDES.md §10.4): the shop's own, with the header following the
 * address only once the page has hydrated, as the root 404 does. src/proxy.ts rewrites every address
 * of the side that is off (/men, /men/…, a men's product, story or fabric) to /unavailable/men, so one
 * page serves many addresses and its HTML must not claim any of them.
 */
export default function ClosedSideLayout({ children }: { children: ReactNode }) {
  return <ShopFrame deferPath>{children}</ShopFrame>
}
