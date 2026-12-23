import type { ReactNode } from 'react'
import { ShopFrame } from '@/ui/ShopFrame'

/** Shop pages: skip link, site header, main, site footer, the bag drawer and the toast region. */
export default function ShopLayout({ children }: { children: ReactNode }) {
  return <ShopFrame>{children}</ShopFrame>
}
