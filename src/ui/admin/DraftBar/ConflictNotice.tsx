'use client'

import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import { Typeset } from '@/ui/Typeset'
import styles from './DraftBar.module.css'

/**
 * The refusal when someone else saved first (a result with `conflict: true`): who and when, in
 * their words ("Priya Nair saved this at 3:40 pm. Open the latest version to see their changes."),
 * and the button that does it. What was typed stays in the form until then, so it can be copied.
 */
export function ConflictNotice({ message }: { message: string }) {
  return (
    <Notice tone="error" title="Your changes were not saved.">
      <p>
        <Typeset text={`${message} Copy any text you want to keep first.`} />
      </p>
      <div className={styles.conflictActions}>
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
          Open latest version
        </Button>
      </div>
    </Notice>
  )
}
