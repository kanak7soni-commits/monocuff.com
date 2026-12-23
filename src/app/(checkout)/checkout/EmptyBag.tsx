'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { Button } from '@/ui/Button'
import styles from './checkout-page.module.css'

/*
 * Placing a cash-on-delivery order empties the bag and refreshes this page while the browser is
 * already on its way to the confirmation. The flag stops the empty-bag redirect from racing it.
 */
let orderPlaced = false

export function markOrderPlaced(placed: boolean) {
  orderPlaced = placed
}

/**
 * Checkout with nothing in the bag goes back to the bag. Without JavaScript, or for the moment
 * before the redirect, the page says so and links there.
 */
export function EmptyBagRedirect() {
  const router = useRouter()
  useEffect(() => {
    if (!orderPlaced) router.replace('/bag')
  }, [router])

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Checkout</h1>
      <div className={styles.empty}>
        <p>Your bag is empty.</p>
        <Button href="/bag" variant="secondary">
          Go to your bag
        </Button>
      </div>
    </div>
  )
}
