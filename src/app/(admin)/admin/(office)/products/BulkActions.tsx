'use client'

import { useRouter } from 'next/navigation'
import { createContext, use, useMemo, useState, type ReactNode } from 'react'
import { changeProductsAction, type BulkResult } from '@/app/actions/admin/bulk'
import { countLabel } from '@/lib/admin-format'
import { LABEL_LENGTH, PRODUCT_RETURNS } from '@/lib/admin-products'
import type { ProductOutcome } from '@/lib/admin-result'
import { ConfirmDialog, type ConfirmField } from '@/ui/admin/ConfirmDialog'
import { WhenReady } from '@/ui/admin/OfficeForm'
import { pinnedBar } from '@/ui/PinnedBar'
import { useWhenHidden } from '@/ui/admin/ResetWhenHidden'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Select } from '@/ui/Select'
import { inSentence } from '@/ui/ShopTheLook/words'
import { toast } from '@/ui/Toast'
import { badgeTick } from './badge-tick'
import { NotChanged } from './NotChanged'
import styles from './products.module.css'

export interface PickableProduct {
  slug: string
  name: string
  isNew: boolean
  /** The badge on its card, in the owner's words. */
  badge: string | null
}

export type BulkChoice = 'price' | 'sale' | 'new-in' | 'not-new-in' | 'collection' | 'category' | 'badge' | 'returns' | 'publish' | 'draft' | 'archive'

/** The changes with a page of their own, where each product is listed with its price now and the new one. */
const PAGES: Partial<Record<BulkChoice, string>> = { price: '/admin/products/price', sale: '/admin/products/sale' }

const CHOICES: Record<BulkChoice, { label: string; title: (what: string) => string; confirm: string; pending: string; says?: string }> = {
  publish: { label: 'Publish', title: (what) => `Publish ${what}?`, confirm: 'Publish', pending: 'Publishing', says: 'Published products can be viewed and bought immediately. A product that is not ready stays as it is, and you will see what it needs.' },
  draft: { label: 'Move to draft', title: (what) => `Move ${what} to draft?`, confirm: 'Move to draft', pending: 'Moving to draft', says: 'Customers do not see products in draft. You can publish again at any time.' },
  archive: { label: 'Archive', title: (what) => `Archive ${what}?`, confirm: 'Archive', pending: 'Archiving', says: 'Customers do not see archived products. Orders and history are kept.' },
  category: { label: 'Change category', title: (what) => `Change the category of ${what}?`, confirm: 'Change category', pending: 'Changing category', says: 'The GST rate, HSN code and size chart do not change. Please check them if the new category is for a different type of item.' },
  collection: { label: 'Add to a collection', title: (what) => `Add ${what} to a collection?`, confirm: 'Add to the collection', pending: 'Adding to the collection', says: 'Added at the end of the collection. A product keeps its category, and can be in several collections.' },
  badge: { label: 'Set a badge', title: (what) => `Set a badge for ${what}?`, confirm: 'Save badge', pending: 'Saving badge', says: 'Shown on the product’s card, unless the product is on sale or low in stock.' },
  returns: { label: 'Change returns', title: (what) => `Change returns for ${what}?`, confirm: 'Change returns', pending: 'Changing returns', says: 'Customers are told on the product page, in the bag and at checkout. A faulty, incorrect or late item can always be returned. Applies to orders placed after you save.' },
  'new-in': { label: 'Add to New in', title: (what) => `Add ${what} to New in?`, confirm: 'Add to New in', pending: 'Adding to New in' },
  'not-new-in': { label: 'Remove from New in', title: (what) => `Remove ${what} from New in?`, confirm: 'Remove from New in', pending: 'Removing from New in' },
  price: { label: 'Change price', title: () => '', confirm: '', pending: '' },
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
  /** The collections picked by hand. */
  collections: readonly { value: string; label: string }[]
  /** The badges in use, suggested as one is typed. */
  badges: readonly string[]
  children: ReactNode
}

/** What a change asks for besides a yes. */
function fieldsFor(choice: BulkChoice, picks: readonly PickableProduct[], { categories, collections, badges }: Pick<BulkActionsProps, 'categories' | 'collections' | 'badges'>): ConfirmField[] {
  switch (choice) {
    case 'category':
      return [{ name: 'categoryId', label: 'New category', kind: 'select', options: categories }]
    case 'collection':
      return [{ name: 'collection', label: 'Collection', kind: 'select', options: collections }]
    case 'not-new-in':
      return badgeTick(picks)
    case 'badge': {
      // Products that share a badge start with it, to change or clear.
      const shared = picks.every((product) => product.badge === picks[0]?.badge) ? picks[0]?.badge : null
      return [{ name: 'label', label: 'Badge', optional: true, hint: `Up to ${LABEL_LENGTH} characters, for example New season or Festive edit. Leave blank to remove the badge.`, maxLength: LABEL_LENGTH, defaultValue: shared ?? '', suggestions: badges }]
    }
    case 'returns':
      return [{ name: 'returns', label: 'Returns', kind: 'select', options: PRODUCT_RETURNS }]
    default:
      return []
  }
}

/**
 * Wraps the list of products: ticking any brings up a bar at the foot of the window with what can be
 * done to all of them, each asked first and reported product by product. Ticks are kept only while
 * the page is open.
 */
export function BulkActions({ products, choices, children, ...options }: BulkActionsProps) {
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
  const what = picks.length === 1 ? inSentence(picks[0]!.name) : countLabel(picks.length, 'product')
  const slugs = picks.map((p) => p.slug).join(',')
  const page = PAGES[choice]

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
        <section ref={pinnedBar} className={styles.bulkBar} aria-label="Change the chosen products">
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
            <Button onClick={() => (page ? router.push(`${page}?products=${slugs}`) : setAsking(true))}>Continue</Button>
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
        fields={fieldsFor(choice, picks, options)}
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
export function PickBox({ slug, name }: Pick<PickableProduct, 'slug' | 'name'>) {
  const picks = use(PicksContext)
  return (
    <WhenReady>
      <Checkbox className={styles.pick} checked={picks?.picked.has(slug) ?? false} onChange={(event) => picks?.toggle(slug, event.target.checked)} label={<span className="visually-hidden">Choose {inSentence(name)}</span>} />
    </WhenReady>
  )
}
