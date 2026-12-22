'use client'

import { useMemo } from 'react'
import { checkValue } from '@/lib/site/checks'
import type { CopyField } from '@/lib/site/copy-checks'
import type { FactValues } from '@/lib/site/facts'
import { siteIndexOf, type LinkChoice } from '@/lib/site/links'
import type { z } from 'zod'
import { Notice } from '@/ui/Notice'
import styles from './ToFinish.module.css'

/** What still stops a value from being published, by its field's path: the checks of Publish, as the editor types. */
export function useToFinish<Schema extends z.ZodType>(schema: Schema, value: unknown, { copy, values, linkChoices }: { copy: (value: z.output<Schema>) => CopyField[]; values: FactValues; linkChoices: readonly LinkChoice[] }): Record<string, string> {
  return useMemo(() => {
    const verdict = checkValue(schema, value, { copy, factsAllowed: true, context: { facts: values, sitePaths: siteIndexOf(linkChoices) } })
    return verdict.ok ? {} : verdict.problems
  }, [schema, value, copy, values, linkChoices])
}

export interface ToFinishProps {
  /** The list's id: the DraftBar links to it. */
  id: string
  /** What is missing (useToFinish). */
  problems: Readonly<Record<string, string>>
  /** What each field is called ("Description for search engines"). */
  labelFor: (path: string) => string
}

/**
 * "To finish before publishing": what a draft still needs, one line for each field, shorter as the
 * owner fills it in. Saving the draft never waits for it. Nothing is shown when nothing is missing.
 */
export function ToFinish({ id, problems, labelFor }: ToFinishProps) {
  const entries = Object.entries(problems)
  if (!entries.length) return null
  return (
    <section id={id} tabIndex={-1} aria-label="To finish before publishing" className={styles.list}>
      <Notice tone="info" title="To finish before publishing">
        <p className={styles.lead}>You can save the draft now and finish it later.</p>
        <ul className={styles.items}>
          {entries.map(([path, message]) => (
            <li key={path}>
              <span className={styles.where}>{labelFor(path)}:</span> {message}
            </li>
          ))}
        </ul>
      </Notice>
    </section>
  )
}
