'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import { errorsAfterReorder } from '@/lib/site/edit'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { Notice } from '@/ui/Notice'
import { toast } from '@/ui/Toast'
import styles from './pages.module.css'

/*
 * What the page and story editors share (Site, Pages and Site, Journal): the server's problems
 * kept beside their rows while rows move, today's date in India, and the part that takes a page or
 * story off the shop or removes it.
 */

/** Today in India, as a date field holds it ("2026-10-31"). */
export const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

/**
 * The problems the server returned (useAdminForm's `errors`), kept beside the rows they were about
 * while sections, points or buttons move: call `reorder(prefix, order)` with a list's new order.
 */
export function useShiftingErrors(errors: Record<string, string>, result: unknown) {
  const [seen, setSeen] = useState(result)
  const [shifted, setShifted] = useState(errors)
  if (seen !== result) {
    setSeen(result)
    setShifted(errors)
  }
  return { errors: shifted, reorder: (prefix: string, order: number[]) => setShifted((current) => errorsAfterReorder(current, prefix, order)) }
}

type Action = (previous: AdminResult | null, form: FormData) => Promise<AdminResult>

export interface TakeOffProps {
  /** "page" or "story". */
  what: 'page' | 'story'
  /** Its address on the shop ("/help/alterations", "/journal/wool-that-lasts"). */
  href: string
  /** Where customers find it: "the shop" or "the journal". */
  where: string
  isPublished: boolean
  /** What links to it or offers it: both actions are refused until these change. */
  linkedFrom: readonly { label: string; officeHref: string }[]
  hidden: Record<string, string>
  unpublish: Action
  remove: Action
  /** Where to go once it is removed (its list). */
  listHref: string
}

/**
 * Taking a page or story off the shop (its address answers Page not found at once; its words are
 * kept as a draft) or removing it (its versions stay in the history). Both ask first. While anything
 * links to it both are refused, so the places are listed instead, each a link to change it there.
 */
export function TakeOff({ what, href, where, isPublished, linkedFrom, hidden, unpublish, remove, listHref }: TakeOffProps) {
  const router = useRouter()
  const thing = what === 'page' ? 'page' : 'story'
  return (
    <section className={styles.danger} aria-labelledby={`${what}-off-title`}>
      <h2 id={`${what}-off-title`} className={styles.dangerTitle}>
        Take the {thing} off {where}
      </h2>
      {linkedFrom.length ? (
        <Notice tone="info" title={what === 'page' ? 'Linked from elsewhere.' : 'Linked or offered elsewhere.'}>
          <p>Change these first, so nobody follows a link to a missing {thing}:</p>
          <ul className={styles.places}>
            {linkedFrom.map((place) => (
              <li key={`${place.officeHref}-${place.label}`}>
                <a href={place.officeHref}>{place.label}</a>
              </li>
            ))}
          </ul>
        </Notice>
      ) : (
        <>
          <p className={styles.note}>
            {isPublished
              ? `Taking it off ${where} keeps its words as a draft, to publish again later; ${href} then shows Page not found. Removing it deletes it for good; its versions stay in the history.`
              : `It is not on ${where}. Removing it deletes it for good; its versions stay in the history.`}
          </p>
          <div className={styles.dangerActions}>
            {isPublished ? (
              <ConfirmDialog
                title={`Take ${href} off ${where}?`}
                confirmLabel={`Take it off ${where}`}
                pendingLabel={`Taking it off ${where}`}
                cancelLabel={`Keep it on ${where}`}
                trigger={{ label: `Take off ${where}`, variant: 'secondary' }}
                hidden={hidden}
                action={unpublish}
              >
                <p>Customers who open {href} will see Page not found. Its words are kept as a draft, to publish again whenever you like.</p>
              </ConfirmDialog>
            ) : null}
            <ConfirmDialog
              title={`Remove ${href}?`}
              confirmLabel={`Remove the ${thing}`}
              pendingLabel={`Removing the ${thing}`}
              cancelLabel={`Keep the ${thing}`}
              trigger={{ label: `Remove the ${thing}`, variant: 'text' }}
              hidden={hidden}
              action={remove}
              onDone={(result) => {
                toast({ message: result.message ?? `The ${thing} is removed.` })
                router.replace(listHref)
              }}
            >
              <p>
                {isPublished ? `It goes from ${where} at once, and ${href} shows Page not found.` : `It was never on ${where}.`} This cannot be undone, but its versions stay in the history.
              </p>
            </ConfirmDialog>
          </div>
        </>
      )}
    </section>
  )
}
