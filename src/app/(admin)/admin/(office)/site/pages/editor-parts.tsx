'use client'

import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import { errorsAfterReorder, rowsMoved } from '@/lib/site/edit'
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
 * Until a row moves they are the form's own, so a field changed since the refusal drops its
 * problem at once (useAdminForm); a change inside a row, or a row added at the end, moves nothing.
 */
export function useShiftingErrors(errors: Record<string, string>, result: unknown) {
  const [moved, setMoved] = useState<{ from: unknown; errors: Record<string, string> } | null>(null)
  const shown = moved && moved.from === result ? moved.errors : errors
  return {
    errors: shown,
    reorder: (prefix: string, order: number[]) => {
      if (rowsMoved(order)) setMoved((current) => ({ from: result, errors: errorsAfterReorder(current && current.from === result ? current.errors : errors, prefix, order) }))
    },
  }
}

type Action = (previous: AdminResult | null, form: FormData) => Promise<AdminResult>

export interface TakeOffProps {
  /** "page" or "story". */
  what: 'page' | 'story'
  /** Its address on the shop ("/help/delivery", "/journal/caring-for-cotton-and-linen"). */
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
 * kept as a draft) or removing it (for good: its versions stay in the database, but no screen reaches
 * them any more, so the dialog says they go). Both ask first. While anything links to it both are
 * refused, so the places are listed instead, each a link to change it there.
 */
export function TakeOff({ what, href, where, isPublished, linkedFrom, hidden, unpublish, remove, listHref }: TakeOffProps) {
  const router = useRouter()
  const titleId = useId()
  const thing = what === 'page' ? 'page' : 'story'
  return (
    <section className={styles.danger} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.dangerTitle}>
        {isPublished ? 'Unpublish or remove' : 'Remove'} this {thing}
      </h2>
      {linkedFrom.length ? (
        <Notice tone="info" title={what === 'page' ? 'This page is linked from other places.' : 'This story is linked or featured in other places.'}>
          <p>Remove these links before you unpublish or remove the {thing}:</p>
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
              ? `Unpublishing hides the ${thing} from ${where} and keeps it as a draft; ${href} then shows Page not found. Removing it permanently deletes the ${thing} and its versions.`
              : `This ${thing} is not published. Removing it permanently deletes the ${thing} and its versions.`}
          </p>
          <div className={styles.dangerActions}>
            {isPublished ? (
              <ConfirmDialog
                title={`Unpublish ${href}?`}
                confirmLabel={`Unpublish ${thing}`}
                pendingLabel={`Unpublishing the ${thing}`}
                cancelLabel="Cancel"
                trigger={{ label: `Unpublish`, variant: 'secondary' }}
                hidden={hidden}
                action={unpublish}
              >
                <p>Customers who open {href} will see Page not found. The {thing} is kept as a draft, so you can publish it again.</p>
              </ConfirmDialog>
            ) : null}
            <ConfirmDialog
              title={`Remove ${href}?`}
              confirmLabel={`Remove ${thing}`}
              pendingLabel={`Removing the ${thing}`}
              cancelLabel="Cancel"
              trigger={{ label: `Remove ${thing}`, variant: 'text' }}
              hidden={hidden}
              action={remove}
              onDone={(result) => {
                toast({ message: result.message ?? `${what === 'page' ? 'Page' : 'Story'} removed.` })
                router.replace(listHref)
              }}
            >
              <p>
                {isPublished
                  ? `The ${thing} and all its versions will be deleted, and ${href} will show Page not found. This cannot be undone. To keep the ${thing} as a draft, unpublish it instead.`
                  : `The ${thing} and all its versions will be deleted. This cannot be undone.`}
              </p>
            </ConfirmDialog>
          </div>
        </>
      )}
    </section>
  )
}
