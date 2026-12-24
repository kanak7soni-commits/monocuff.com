'use client'

import { useEffect } from 'react'
import { PageHeading } from '@/ui/admin/PageHeader/PageHeading'
import { Button } from '@/ui/Button'
import styles from './boundary.module.css'

/**
 * An office page that could not be loaded (the database unreachable for a moment, say). The
 * header and navigation stay; nothing was changed by the failed page.
 */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[admin] page failed', error)
  }, [error])
  return (
    <div role="alert">
      <PageHeading title="Something went wrong" />
      <div className={styles.body}>
        <p>This page could not be loaded. Please try again. If the problem continues, contact an owner.</p>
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
