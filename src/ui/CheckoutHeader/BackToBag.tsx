'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon } from '@/ui/Icon'
import styles from './CheckoutHeader.module.css'

/** "Back to bag", on the checkout itself; once an order is placed (the payment pages) it is not offered. */
export function BackToBag() {
  const pathname = usePathname()
  if (pathname?.startsWith('/checkout/pay')) return null
  return (
    <Link href="/bag" className={styles.back}>
      <Icon name="chevron-left" size={14} strokeWidth={1.4} className={styles.backIcon} />
      Back to bag
    </Link>
  )
}
