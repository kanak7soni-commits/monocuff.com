'use client'

import { useEffect } from 'react'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Button } from '@/ui/Button'
import styles from './boundary.module.css'

/**
 * An office page that could not be shown (the database out of reach for a moment, say). The
 * header and navigation stay; nothing was changed by the failed page.
 */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[admin] page failed', error)
  }, [error])
  return (
    <div role="alert">
      <PageHeader title="This page could not be shown" />
      <div className={styles.body}>
        <p>Nothing has been changed. Please try again in a moment; if it keeps happening, tell an owner.</p>
        {error.digest ? <p className={styles.reference}>Reference {error.digest}</p> : null}
        <div>
          <Button variant="secondary" onClick={reset}>
            Try again
          </Button>
        </div>
      </div>
    </div>
  )
}
