'use client'

import { useEffect } from 'react'
import { useClientServices } from '@/ui/Brand'
import { Button } from '@/ui/Button'
import styles from './error.module.css'

/**
 * A shop page that fails to draw (the database out of reach for a moment, say) keeps the header
 * and footer around this message, so the shopper can try again or go elsewhere, instead of the
 * whole document being replaced by the global error page. The wording is the global error's.
 */
export default function ShopError({ error, retry }: { error: unknown; retry: () => void }) {
  const { phone, phoneHref } = useClientServices()
  useEffect(() => {
    console.error(error)
  }, [error])

  const digest =
    typeof error === 'object' && error !== null && 'digest' in error && typeof error.digest === 'string' ? error.digest : null

  return (
    <div className={styles.body}>
      <h1 className={styles.title}>Something went wrong</h1>
      <p className={styles.text} role="alert">
        Please try again. If the problem continues, contact customer care on <a href={phoneHref}>{phone}</a>.
      </p>
      {digest ? (
        <p className={styles.reference}>
          Please quote reference <span className="num">{digest}</span> when you contact us.
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button onClick={() => retry()}>Try again</Button>
      </div>
    </div>
  )
}
