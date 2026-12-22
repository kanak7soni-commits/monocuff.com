'use client'

import { useRouter } from 'next/navigation'
import { createContext, use, useMemo, useState, type ReactNode } from 'react'
import { changeProductsAction, type BulkResult } from '@/app/actions/admin/bulk'
import { countLabel } from '@/lib/admin-format'
import type { ProductOutcome } from '@/lib/admin-result'
import { ConfirmDialog, type ConfirmField } from '@/ui/admin/ConfirmDialog'
import { WhenReady } from '@/ui/admin/OfficeForm'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Select } from '@/ui/Select'
import { toast } from '@/ui/Toast'
import { NotChanged } from './NotChanged'
import styles from './products.module.css'

export interface PickableProduct {
  slug: string
  name: string
}

export type BulkChoice = 'publish' | 'draft' | 'archive' | 'category' | 'new-in' | 'not-new-in' | 'sale'

const CHOICES: Record<BulkChoice, { label: string; title: (what: string) => string; confirm: string; pending: string; says?: string }> = {
  publish: { label: 'Publish', title: (what) => `Publish ${what}?`, confirm: 'Publish', pending: 'Publishing', says: 'Published products can be viewed and bought immediately. A product that is not ready stays as it is, and you will see what it needs.' },
  draft: { label: 'Move to draft', title: (what) => `Move ${what} to draft?`, confirm: 'Move to draft', pending: 'Moving to draft', says: 'Customers do not see products in draft. You can publish again at any time.' },
  archive: { label: 'Archive', title: (what) => `Archive ${what}?`, confirm: 'Archive', pending: 'Archiving', says: 'Customers do not see archived products. Orders and history are kept.' },
  category: { label: 'Change category', title: (what) => `Change the category of ${what}?`, confirm: 'Change category', pending: 'Changing the category', says: 'The GST rate, HSN code and size chart do not change. Please check them if the new category is for a different type of item.' },
  'new-in': { label: 'Add to New in', title: (what) => `Add ${what} to New in?`, confirm: 'Add to New in', pending: 'Adding to New in' },
  'not-new-in': { label: 'Remove from New in', title: (what) => `Remove ${what} from New in?`, confirm: 'Remove from New in', pending: 'Removing from New in' },
  sale: { label: 'Set a sale', title: () => '', confirm: '', pending: '' },
}

interface Picks {
  picked: ReadonlySet<string>
  toggle: (slug: string, on: boolean) => void
}

const PicksContext = createContext<Picks | null>(null)

export interface BulkActionsProps {
  /** The products on this page of the list. */
  products: readonly PickableProduct[]
  /** The changes this member of staff may make, in order; empty shows the list alone. */
  choices: readonly BulkChoice[]
  categories: readonly { value: string; label: string }[]
  children: ReactNode
}

/**
 * Wraps the list of products: ticking any brings up a bar at the foot of the window with what can be
 * done to all of them, each asked first and reported product by product. Ticks are kept only while
 * the page is open.
 */
export function BulkActions({ products, choices, categories, children }: BulkActionsProps) {
  const router = useRouter()
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [choice, setChoice] = useState<BulkChoice>(choices[0] ?? 'publish')
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState<readonly ProductOutcome[]>([])
  useWhenHidden(() => {
    setChosen(new Set())
    setFailed([])
  })
  // A product that has left the list (another page, another filter) is not changed unseen.
  const picks = products.filter((product) => chosen.has(product.slug))
  const value = useMemo<Picks>(
    () => ({
      picked: chosen,
      toggle: (slug, on) =>
        setChosen((before) => {
          const next = new Set(before)
          if (on) next.add(slug)
          else next.delete(slug)
          return next
        }),
    }),
    [chosen],
  )
  const { title, confirm, pending, says } = CHOICES[choice]
  const what = picks.length === 1 ? picks[0]!.name : countLabel(picks.length, 'product')
  const slugs = picks.map((p) => p.slug).join(',')
  const fields: ConfirmField[] = choice === 'category' ? [{ name: 'categoryId', label: 'New category', kind: 'select', options: categories }] : []

  function finished(result: BulkResult) {
    if (!result.ok) return
    if (result.message) toast({ message: result.message })
    const refusals = (result.outcomes ?? []).filter((outcome) => !outcome.ok)
    setFailed(refusals)
    setChosen(new Set(refusals.map((outcome) => outcome.slug)))
  }

  return (
    <PicksContext value={value}>
      {failed.length ? <NotChanged outcomes={failed} onClose={() => setFailed([])} /> : null}
      {children}
      {picks.length && choices.length ? (
        <section className={styles.bulkBar} aria-label="Change the chosen products">
          <p className={styles.bulkCount} role="status">
            {countLabel(picks.length, 'product')} chosen
          </p>
          <div className={styles.bulkChoice}>
            <Select aria-label="Change to make" value={choice} onChange={(event) => setChoice(event.target.value as BulkChoice)}>
              {choices.map((option) => (
                <option key={option} value={option}>
                  {CHOICES[option].label}
                </option>
              ))}
            </Select>
            <Button onClick={() => (choice === 'sale' ? router.push(`/admin/products/sale?products=${slugs}`) : setAsking(true))}>Continue</Button>
          </div>
          <div className={styles.bulkPicks}>
            {picks.length < products.length ? (
              <Button variant="text" onClick={() => setChosen(new Set(products.map((p) => p.slug)))}>
                Choose all {products.length}
              </Button>
            ) : null}
            <Button variant="text" onClick={() => setChosen(new Set())}>
              Clear
            </Button>
          </div>
        </section>
      ) : null}
      <ConfirmDialog
        open={asking && picks.length > 0}
        onClose={() => setAsking(false)}
        title={title(what)}
        confirmLabel={confirm}
        pendingLabel={pending}
        fields={fields}
        hidden={{ change: choice, products: slugs }}
        action={changeProductsAction}
        onDone={(result) => finished(result as BulkResult)}
      >
        {says ? <p>{says}</p> : null}
        {picks.length > 1 ? (
          <ul className={styles.bulkNames}>
            {picks.map((product) => (
              <li key={product.slug}>{product.name}</li>
            ))}
          </ul>
        ) : null}
      </ConfirmDialog>
    </PicksContext>
  )
}

/** The tick box of a product's row. */
export function PickBox({ slug, name }: PickableProduct) {
  const picks = use(PicksContext)
  return (
    <WhenReady>
      <Checkbox className={styles.pick} checked={picks?.picked.has(slug) ?? false} onChange={(event) => picks?.toggle(slug, event.target.checked)} label={<span className="visually-hidden">Choose {name}</span>} />
    </WhenReady>
  )
}
