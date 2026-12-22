'use client'

import { useEffect } from 'react'
import { useWording } from '@/ui/Brand'
import { Button } from '@/ui/Button'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { Typeset } from '@/ui/Typeset'
import styles from './error.module.css'

/**
 * A shop page that fails to draw (the database out of reach for a moment, say) keeps the header
 * and footer around this message, so the shopper can try again or go elsewhere, instead of the
 * whole document being replaced by the global error page. The wording is the owner's (Site, Standard
 * wording), as the global error's is.
 */
export default function ShopError({ error, retry }: { error: unknown; retry: () => void }) {
  const { heading, text } = useWording().error
  useEffect(() => {
    console.error(error)
  }, [error])

  const digest =
    typeof error === 'object' && error !== null && 'digest' in error && typeof error.digest === 'string' ? error.digest : null

  return (
    <div className={styles.body}>
      <div role="alert" className={styles.words}>
        <h1 className={styles.title}>
          <Typeset text={heading} />
        </h1>
        {text ? (
          <p className={styles.text}>
            <InlineText text={text} />
          </p>
        ) : null}
      </div>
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
