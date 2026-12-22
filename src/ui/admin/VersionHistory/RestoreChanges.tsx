'use client'

import { useEffect, useState } from 'react'
import { versionChangesAction } from '@/app/actions/admin/site/versions'
import type { Change } from '@/lib/site/changes'
import { Typeset } from '@/ui/Typeset'
import styles from './VersionHistory.module.css'

/** How many changes are listed before the rest are counted. */
const LISTED = 30

/**
 * What restoring a version of the settings will change, in the dialog that asks first: each setting,
 * what it is now and what it will be. Read when the dialog opens, against what is held at that moment.
 */
export function RestoreChanges({ documentKey, revision }: { documentKey: string; revision: number }) {
  const [changes, setChanges] = useState<Change[] | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let current = true
    versionChangesAction(documentKey, revision).then(
      (result) => current && setChanges(result.ok ? result.changes : 'failed'),
      () => current && setChanges('failed'),
    )
    return () => {
      current = false
    }
  }, [documentKey, revision])

  return (
    <div className={styles.changes} aria-live="polite">
      {changes === 'loading' ? <p>Comparing this version with the current one.</p> : null}
      {changes === 'failed' ? <p>The changes could not be listed. You can still restore this version.</p> : null}
      {Array.isArray(changes) && !changes.length ? <p>This version is the same as the current one. Nothing will change.</p> : null}
      {Array.isArray(changes) && changes.length ? (
        <>
          <p className={styles.changesTitle}>What will change</p>
          <dl className={styles.changesList}>
            {changes.slice(0, LISTED).map((change, i) => (
              <div key={i}>
                <dt>{change.what}</dt>
                {change.from === null || change.to === null ? (
                  <dd>Will change to the version you are restoring.</dd>
                ) : (
                  <>
                    <dd>
                      Now: <Typeset text={change.from} />
                    </dd>
                    <dd>
                      Restored: <Typeset text={change.to} />
                    </dd>
                  </>
                )}
              </div>
            ))}
          </dl>
          {changes.length > LISTED ? <p>And {changes.length - LISTED === 1 ? 'one more change' : `${changes.length - LISTED} more changes`}.</p> : null}
        </>
      ) : null}
    </div>
  )
}
