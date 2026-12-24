'use client'

import Link from 'next/link'
import { useId, useState, type ReactNode } from 'react'
import { linkPageAction } from '@/app/actions/admin/site/pages'
import { bringBackAction } from '@/app/actions/admin/site/versions'
import type { AdminResult } from '@/lib/admin-result'
import { errorsAfterReorder, rowsMoved } from '@/lib/site/edit'
import { ActionButton } from '@/ui/admin/ActionButton'
import { ConfirmDialog, type ConfirmAction, type ConfirmDialogProps } from '@/ui/admin/ConfirmDialog'
import { LinkedFrom } from '@/ui/admin/LinkedFrom'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { toast } from '@/ui/Toast'
import styles from './pages.module.css'

/*
 * What the page and story editors share (Site, Pages and Site, Journal): the server's problems
 * kept beside their rows while rows move, and the part that takes a page or
 * story off the shop or removes it.
 */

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
  /** What links to it or features it: said before it is unpublished; it cannot be removed until these change. */
  linkedFrom: readonly { label: string; officeHref: string }[]
  hidden: Record<string, string>
  unpublish: Action
  /** Its version once it is unpublished (useDocumentState's `moved`). */
  onUnpublished: (version: number) => void
  remove: Action
  /** Where to go once it is removed (its list). */
  listHref: string
}

/** Restore as a draft: one press, which changes nothing in the shop; then the page or story opens. */
export function BringBack({ kind, id, title }: { kind: 'page' | 'story'; id: number; title: string }) {
  const router = useRouterHere()
  return (
    <ActionButton
      label="Restore as a draft"
      hiddenText={` (${title})`}
      pendingLabel="Restoring"
      variant="text"
      hidden={{ kind, id: String(id) }}
      action={bringBackAction}
      onDone={(result) => {
        toast({ message: result.message ?? 'Restored as a draft.' })
        router.push(`/admin/site/${kind === 'page' ? 'pages' : 'journal'}/${id}`)
      }}
    />
  )
}

/** Says that it is unpublished, and gives the editor the version it has now. */
const unpublished =
  (onUnpublished: TakeOffProps['onUnpublished']): ConfirmDialogProps['onDone'] =>
  (result) => {
    if (result.message) toast({ message: result.message })
    const { version } = result as { version?: number }
    if (version) onUnpublished(version)
  }

/** The address at the head of an editor, outside its form (Change address is a form of its own). */
export function AddressLine({ href, note, children }: { href: string; note?: string | null; children?: ReactNode }) {
  return (
    <div className={styles.addressLine}>
      <span>Web address</span>
      <span className={styles.addressValue}>{href}</span>
      {note ? <span className={styles.note}>{note}</span> : null}
      {children}
    </div>
  )
}

/** Where a page is linked from, and one press to add it to the menu or the footer once it is published. */
export function PageLinks({ id, isPublished, fixed, linkedFrom, addTo }: { id: number; isPublished: boolean; fixed: boolean; linkedFrom: TakeOffProps['linkedFrom']; addTo: readonly ('menu' | 'footer')[] }) {
  const titleId = useId()
  return (
    <section className={styles.part} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.partTitle}>
        Links to this page
      </h2>
      {linkedFrom.length ? (
        <LinkedFrom places={linkedFrom} />
      ) : (
        <p className={styles.note}>
          {fixed ? 'Fixed parts of the shop link to this page. No menu, page or button links to it.' : isPublished ? 'Not linked from anywhere. Customers can open it only by its web address.' : 'Not linked from anywhere. Once it is published, you can add it to the menu or the footer here.'}
        </p>
      )}
      {addTo.length ? (
        <div className={styles.partActions}>
          {addTo.map((place) => (
            <ActionButton
              key={place}
              label={place === 'footer' ? 'Add to the footer' : 'Add to the menu'}
              pendingLabel={place === 'footer' ? 'Adding to the footer' : 'Adding to the menu'}
              variant="secondary"
              hidden={{ id: String(id), place }}
              action={linkPageAction}
            />
          ))}
        </div>
      ) : null}
    </section>
  )
}

/** A copy of the page or story as a draft: a start for the next one like it. Opens the copy. */
export function Duplicate({ what, id, action }: { what: 'page' | 'story'; id: number; action: ConfirmAction }) {
  const router = useRouterHere()
  const titleId = useId()
  return (
    <section className={styles.part} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.partTitle}>
        Duplicate this {what}
      </h2>
      <p className={styles.note}>Adds a copy as a draft, with its own web address, and opens it. The copy contains the last saved version.</p>
      <ActionButton
        label={`Duplicate ${what}`}
        pendingLabel={`Duplicating ${what}`}
        variant="secondary"
        action={action}
        hidden={{ id: String(id) }}
        onDone={(result) => {
          toast({ message: result.message ?? `${what === 'page' ? 'Page' : 'Story'} duplicated.` })
          const copy = (result as { id?: number }).id
          if (copy) router.push(what === 'page' ? `/admin/site/pages/${copy}` : `/admin/site/journal/${copy}`)
        }}
      />
    </section>
  )
}

/** Taking About or Credits off the shop, the fixed pages it can do without: once nothing links to it. Never removed. `children` is what to know first. */
export function Unpublish({ href, linkedFrom, hidden, unpublish, onUnpublished, children }: Pick<TakeOffProps, 'href' | 'linkedFrom' | 'hidden' | 'unpublish' | 'onUnpublished'> & { children?: ReactNode }) {
  const titleId = useId()
  return (
    <section className={styles.part} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.partTitle}>
        Unpublish this page
      </h2>
      <p className={styles.note}>
        Unpublishing hides the page from the shop and keeps it as a draft; {href} then shows Page not found. {linkedFrom.length ? 'It can be unpublished once the links above are gone. ' : ''}This is a fixed page, so it cannot be removed.
      </p>
      {linkedFrom.length ? null : (
        <div className={styles.partActions}>
          <ConfirmDialog
            title={`Unpublish ${href}?`}
            confirmLabel="Unpublish page"
            pendingLabel="Unpublishing page"
            cancelLabel="Cancel"
            trigger={{ label: 'Unpublish', variant: 'secondary' }}
            hidden={hidden}
            action={unpublish}
            onDone={unpublished(onUnpublished)}
          >
            {children}
            <p>Customers who open {href} will see Page not found. The page is kept as a draft, so you can publish it again.</p>
          </ConfirmDialog>
        </div>
      )}
    </section>
  )
}

/** What Credits is for, said before it is unpublished: the photographs still in use that it names, and the PIN code data, whose licence asks for a credit. */
export function CreditsWarning({ photographs }: { photographs: readonly string[] }) {
  const named = photographs.slice(0, 5)
  const more = photographs.length - named.length
  return (
    <>
      {named.length ? (
        <p>
          The shop still uses {photographs.length === 1 ? 'a photograph' : `${photographs.length} photographs`} credited on this page: {named.join(', ')}
          {more ? ` and ${more} more` : ''}. Check that the licence of each allows its use without a credit, or replace {photographs.length === 1 ? 'it' : 'them'} first.
        </p>
      ) : null}
      <p>The PIN code data used for delivery estimates must be credited in the shop. Credit it on another page before you unpublish this one.</p>
    </>
  )
}

/**
 * Taking a page or story off the shop (its address answers Page not found at once; its words are
 * kept as a draft) or removing it (it goes to Removed at the end of the list, with its versions, and
 * can be brought back as a draft). Both ask first. Unpublishing says what links to it,
 * since the shop then shows those links as plain words; removing waits until nothing does (a
 * story's are listed here, a page's in PageLinks above).
 */
export function TakeOff({ what, href, where, isPublished, linkedFrom, hidden, unpublish, onUnpublished, remove, listHref }: TakeOffProps) {
  const router = useRouterHere()
  const titleId = useId()
  const linked = linkedFrom.length > 0
  return (
    <section className={styles.part} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.partTitle}>
        {isPublished ? 'Unpublish or remove' : 'Remove'} this {what}
      </h2>
      <p className={styles.note}>
        {isPublished ? `Unpublishing hides the ${what} from ${where} and keeps it as a draft; ${href} then shows Page not found. ` : `This ${what} is not published. `}
        {isPublished ? null : (
          <>
            To send visitors who open {href} to another page, <Link href={`/admin/site/addresses?from=${encodeURIComponent(href)}`}>add it to Old addresses</Link>.{' '}
          </>
        )}
        {linked ? (what === 'page' ? 'It can be removed once the links above are gone.' : 'It can be removed once nothing links to it or features it. Change these first:') : `Removing it takes the ${what} out of the list. It is kept under Removed, where you can restore it as a draft.`}
      </p>
      {linked && what === 'story' ? (
        <ul className={styles.places}>
          {linkedFrom.map((place) => (
            <li key={`${place.officeHref}-${place.label}`}>
              <a href={place.officeHref}>{place.label}</a>
            </li>
          ))}
        </ul>
      ) : null}
      <div className={styles.partActions}>
        {isPublished ? (
          <ConfirmDialog
            title={`Unpublish ${href}?`}
            confirmLabel={`Unpublish ${what}`}
            pendingLabel={`Unpublishing ${what}`}
            cancelLabel="Cancel"
            trigger={{ label: `Unpublish`, variant: 'secondary' }}
            hidden={hidden}
            action={unpublish}
            onDone={unpublished(onUnpublished)}
          >
            <p>Customers who open {href} will see Page not found. The {what} is kept as a draft, so you can publish it again.</p>
            <LinkedFrom places={linkedFrom}>Until you publish it again, menu links and buttons to it are hidden. Where a text links to it, the words stay without the link.</LinkedFrom>
          </ConfirmDialog>
        ) : null}
        {linked ? null : (
          <ConfirmDialog
            title={`Remove ${href}?`}
            confirmLabel={`Remove ${what}`}
            pendingLabel={`Removing ${what}`}
            cancelLabel="Cancel"
            trigger={{ label: `Remove ${what}`, variant: 'text' }}
            hidden={hidden}
            action={remove}
            onDone={(result) => {
              toast({ message: result.message ?? `${what === 'page' ? 'Page' : 'Story'} removed.` })
              router.replace(listHref)
            }}
          >
            <p>
              {isPublished ? `Customers who open ${href} will see Page not found. ` : ''}The {what} is kept with its versions under Removed, at the end of {what === 'page' ? 'Pages' : 'Journal'}, where you can restore it as a draft.
            </p>
          </ConfirmDialog>
        )}
      </div>
    </section>
  )
}
