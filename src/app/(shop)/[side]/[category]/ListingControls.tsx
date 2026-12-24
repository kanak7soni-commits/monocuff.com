'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type CSSProperties,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react'
import {
  appliedFilters,
  FACET_KEYS,
  FACET_PARAM,
  FACET_TITLE,
  filterCount,
  listingHref,
  showingLabel,
  showItemsLabel,
  sizeConversionNote,
  sortLabel,
  sortOptionsFor,
  withFacetValue,
  withoutFacet,
  withoutFilters,
  withSale,
  withSort,
  type FacetKey,
  type FacetOption,
  type filtersOffered,
  type Facets,
  type ListingQuery,
  type ListingSort,
  type OrderedCollection,
} from '@/lib/listing'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { Icon } from '@/ui/Icon'
import { Radio } from '@/ui/RadioCard'
import { sentFrom } from '@/ui/still-there'
import { TapeMeasure } from '@/ui/TapeMeasure'
import { Typeset } from '@/ui/Typeset'
import styles from './ListingControls.module.css'

/*
 * The collection's filters, sort and "Load more". The address is the state: every control is a
 * link or part of a GET form, so the page works before (and without) JavaScript. Once the page is
 * interactive, a change applies at once (the grid and the counts follow from the server), the
 * first change while a panel or the phone sheet is open adds a history entry and later ones in
 * the same panel replace it, so the back button steps back one decision at a time.
 */

const SIZE_GUIDE_HREF = '/help/size-guide'

const noop = () => () => {}
/** False on the server and while hydrating, true once the page is interactive. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  )
}

interface ListingContextValue {
  path: string
  /** Which collection it is, for the orders it offers (`sortOptionsFor`). */
  collection: OrderedCollection
  /** The view shown, or the one being loaded while a change is under way. */
  query: ListingQuery
  pending: boolean
  /** Read out after each change: "Showing 12 of 18 items". */
  announcement: string
  go: (next: ListingQuery, options?: { replace?: boolean }) => void
}

const ListingContext = createContext<ListingContextValue | null>(null)

function useListing(): ListingContextValue {
  const value = use(ListingContext)
  if (!value) throw new Error('Listing controls must be rendered inside <ListingFrame>.')
  return value
}

export interface ListingFrameProps {
  /** The collection's address without a query: "/men/oxford-shirts". */
  path: string
  collection: OrderedCollection
  query: ListingQuery
  announcement: string
  children: ReactNode
}

/** Holds the view being shown and changes it; marks the results as busy while a change loads. */
export function ListingFrame({ path, collection, query, announcement, children }: ListingFrameProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [optimistic, setOptimistic] = useOptimistic(query)

  const go = useCallback(
    (next: ListingQuery, { replace = false }: { replace?: boolean } = {}) => {
      const href = listingHref(path, next)
      startTransition(() => {
        setOptimistic(next)
        if (replace) router.replace(href, { scroll: false })
        else router.push(href, { scroll: false })
      })
    },
    [path, router, setOptimistic],
  )

  return (
    <ListingContext value={{ path, collection, query: optimistic, pending, announcement, go }}>
      <div className={styles.frame} data-pending={pending || undefined} aria-busy={pending || undefined}>
        {children}
      </div>
      <p role="status" className="visually-hidden">
        {announcement}
      </p>
    </ListingContext>
  )
}

interface FilterLinkProps {
  query: ListingQuery
  /** Replace the current history entry instead of adding one. */
  replace?: boolean
  onNavigate?: () => void
  className?: string
  children: ReactNode
  'aria-label'?: string
  'aria-current'?: 'true'
}

/** A link to another view of the collection; once interactive it changes the view in place. */
export function FilterLink({ query, replace, onNavigate, children, ...rest }: FilterLinkProps) {
  const { path, go } = useListing()
  function click(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    go(query, { replace })
    onNavigate?.()
  }
  return (
    <a href={listingHref(path, query)} onClick={click} {...rest}>
      {children}
    </a>
  )
}

/* ───────────────────────── Filters ───────────────────────── */

/** The filters shown as controls (`filtersOffered`); the applied ones keep their chips whichever they are. */
type Offered = ReturnType<typeof filtersOffered>

export /** The view with what has been ticked in a form of filters since the server sent it. */
function withEarlyTicks(query: ListingQuery, form: HTMLFormElement): ListingQuery {
  // Reloaded or come back to, a page can have ticks put back by the browser: the address says what is chosen, unless a panel is open.
  const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  const own = visit?.type === 'navigate' || form.closest('details[open]') || form.querySelector('details[open]')
  let next = query
  for (const tick of form.querySelectorAll<HTMLInputElement>('input:not([type="hidden"])')) {
    if (tick.checked === tick.defaultChecked) continue
    const facet = FACET_KEYS.find((key) => FACET_PARAM[key] === tick.name)
    if (!own) tick.checked = tick.defaultChecked
    else if (facet) next = withFacetValue(next, facet, tick.value, tick.checked)
    else if (tick.name === 'sale') next = withSale(next, tick.checked)
    else if (tick.checked) next = withSort(next, tick.value as ListingSort)
  }
  return next
}

interface FilterControlsProps {
  facets: Facets
  offered: Offered
  /** Items in the view. */
  total: number
}

/**
 * The toolbar from 768 px (Size, Colour, Fabric, Price, Sale and Sort, each panel a disclosure),
 * the applied filters with "Clear all", and on phones the sticky "Filter and sort (1)" button
 * that opens the filter sheet.
 */
export function FilterControls({ facets, offered, total }: FilterControlsProps) {
  const { query, announcement, go } = useListing()
  const hydrated = useHydrated()
  const [sheetOpen, setSheetOpen] = useState(false)
  // True once a change has added a history entry in the panel or sheet that is open now.
  const session = useRef(false)
  const startSession = useCallback(() => {
    session.current = false
  }, [])

  const change = useCallback(
    (next: ListingQuery, inSession = true) => {
      go(next, { replace: inSession && session.current })
      session.current = inSession
    },
    [go],
  )

  // On a slow phone the sheet, or a panel, can be opened and ticked before the page is ready, and React hears nothing of it:
  // what was ticked is applied now, and the window that takes the sheet's place opens with it.
  const phoneBarRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = phoneBarRef.current?.parentElement
    if (hydrated || !frame) return
    const sheet = frame.querySelector(`.${styles.sheetFallback}[open]`)
    if (sheet) setSheetOpen(true)
    const ticked = withEarlyTicks(query, (sheet ?? frame).querySelector('form')!)
    if (ticked !== query) change(ticked)
  }, [hydrated, query, change])

  const chips = appliedFilters(query, facets)
  const count = filterCount(query)
  const controlName = offered.facets.length || offered.sale ? 'Filter and sort' : 'Sort'

  // A removed chip takes its link with it: focus moves to the chip now in its place, or, when
  // none are left, to the first filter (from 768 px) or the "Filter and sort" button (phones).
  const refocus = useRef<{ area: 'bar' | 'phone'; index: number } | null>(null)
  const chipsKey = chips.map((chip) => `${chip.key}:${chip.value}`).join('|')
  useEffect(() => {
    const target = refocus.current
    const frame = phoneBarRef.current?.parentElement
    refocus.current = null
    if (!target || !frame) return
    const links = frame.querySelectorAll<HTMLElement>(`.${target.area === 'phone' ? styles.phoneChip : styles.chip}`)
    const next =
      links[Math.min(target.index, links.length - 1)] ??
      frame.querySelector<HTMLElement>(target.area === 'phone' ? `.${styles.sheetTrigger}` : `.${styles.bar} summary`)
    next?.focus()
  }, [chipsKey])
  const removing = useCallback((area: 'bar' | 'phone', index: number) => {
    refocus.current = { area, index }
  }, [])

  return (
    <>
      <FilterBar facets={facets} offered={offered} total={total} hydrated={hydrated} change={change} onPanelOpen={startSession} />

      {chips.length > 0 ? (
        <div className={styles.applied}>
          <h2 className="visually-hidden">Filters</h2>
          <ul className={styles.chips}>
            {chips.map((chip, index) => (
              <li key={`${chip.key}-${chip.value}`}>
                <FilterLink query={chip.query} className={styles.chip} aria-label={chip.removeLabel} onNavigate={() => removing('bar', index)}>
                  <ChipText label={chip.label} />
                  <Icon name="close" size={10} strokeWidth={1.4} />
                </FilterLink>
              </li>
            ))}
          </ul>
          <FilterLink query={withoutFilters(query)} className={styles.clearAll} onNavigate={() => removing('bar', chips.length)}>
            Clear all
          </FilterLink>
        </div>
      ) : null}

      <div className={styles.phoneBar} ref={phoneBarRef}>
        {hydrated ? (
          <button
            type="button"
            className={styles.sheetTrigger}
            aria-haspopup="dialog"
            onClick={() => {
              startSession()
              setSheetOpen(true)
            }}
          >
            <Icon name="filter" size={18} />
            <span>
              {controlName}{count > 0 ? <span className="num"> ({count})</span> : null}
            </span>
          </button>
        ) : (
          <details className={styles.sheetFallback}>
            <summary className={styles.sheetTrigger}>
              <Icon name="filter" size={18} />
              <span>
                {controlName}{count > 0 ? <span className="num"> ({count})</span> : null}
              </span>
            </summary>
            <SheetForm facets={facets} offered={offered} total={total} change={change} hydrated={false} />
          </details>
        )}
        {chips.length > 0 ? (
          <ul className={styles.phoneChips} aria-label="Filters">
            {chips.map((chip, index) => (
              <li key={`${chip.key}-${chip.value}`}>
                <FilterLink query={chip.query} className={styles.phoneChip} aria-label={chip.removeLabel} onNavigate={() => removing('phone', index)}>
                  <ChipText label={chip.label} />
                  <Icon name="close" size={10} strokeWidth={1.4} />
                </FilterLink>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {hydrated ? (
        <Drawer
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title={controlName}
          side="bottom"
          closeLabel="Close filters"
          className={styles.sheetDialog}
          bodyClassName={styles.sheetBody}
          footerClassName={styles.sheetFooter}
          footer={<SheetFooter total={total} count={count} onDone={() => setSheetOpen(false)} hydrated />}
        >
          <SheetForm facets={facets} offered={offered} total={total} change={change} hydrated />
          {/* The page's own words are out of reach while the sheet covers it. */}
          {sheetOpen ? (
            <p role="status" className="visually-hidden">
              {announcement}
            </p>
          ) : null}
        </Drawer>
      ) : null}
    </>
  )
}

/** "Price: Under ₹20,000" keeps its amount in the shop face as a price. */
function ChipText({ label }: { label: string }) {
  const [title, ...rest] = label.split(': ')
  if (!rest.length) {
    return (
      <span>
        <Typeset text={label} />
      </span>
    )
  }
  return (
    <span>
      {title}: <span className="price">{rest.join(': ')}</span>
    </span>
  )
}

interface ChangeProps {
  change: (next: ListingQuery, inSession?: boolean) => void
  hydrated: boolean
}

/* ───────────── The toolbar (768 px and up) ───────────── */

function FilterBar({
  facets,
  offered,
  total,
  hydrated,
  change,
  onPanelOpen,
}: { facets: Facets; offered: Offered; total: number; onPanelOpen: () => void } & ChangeProps) {
  const { path, collection, query } = useListing()
  const formRef = useRef<HTMLFormElement>(null)

  // Esc, a press outside and the focus going on to something else close the open panel, which would cover it.
  useEffect(() => {
    const form = formRef.current
    if (!form) return
    function onPointerDown(event: PointerEvent) {
      for (const details of form!.querySelectorAll('details[open]')) {
        if (!details.contains(event.target as Node)) (details as HTMLDetailsElement).open = false
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const open = form!.querySelector<HTMLDetailsElement>('details[open]')
      if (!open) return
      event.preventDefault()
      open.open = false
      open.querySelector('summary')?.focus()
    }
    function onFocusOut({ relatedTarget }: FocusEvent) {
      const open = form!.querySelector<HTMLDetailsElement>('details[open]')
      if (open && relatedTarget instanceof Node && !open.contains(relatedTarget)) open.open = false
    }
    document.addEventListener('pointerdown', onPointerDown)
    form.addEventListener('keydown', onKeyDown)
    form.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      form.removeEventListener('keydown', onKeyDown)
      form.removeEventListener('focusout', onFocusOut)
    }
  }, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    if (!hydrated) return
    // The changes are already shown; "Show 18 items" closes the panel.
    event.preventDefault()
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const details = submitter?.closest('details')
    if (details) {
      details.open = false
      details.querySelector('summary')?.focus()
    }
  }

  const newSession = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open) onPanelOpen()
  }

  return (
    <form ref={formRef} method="get" action={path} className={styles.bar} onSubmit={submit} aria-label="Filter and sort">
      <div className={styles.barFilters} role="group" aria-label="Filters">
        {offered.facets.map((key) => (
          <FacetPanel key={key} facetKey={key} options={facets[key]} total={total} change={change} onToggle={newSession} />
        ))}
        {offered.sale ? (
          <label className={styles.toggle}>
            <input
              type="checkbox"
              name="sale"
              value="1"
              checked={query.sale}
              onChange={(event) => change(withSale(query, event.currentTarget.checked), false)}
              className={styles.hiddenInput}
            />
            Sale
          </label>
        ) : null}
        {query.sort !== 'recommended' ? <input type="hidden" name="sort" value={query.sort} /> : null}
        <noscript>
          <button type="submit" className={styles.noscriptApply}>
            {showItemsLabel(total)}
          </button>
        </noscript>
      </div>

      <details name="listing-panel" className={`${styles.panelHost} ${styles.sortHost}`} onToggle={newSession}>
        <summary className={styles.sortButton}>
          <span>
            Sort: <b className={styles.sortValue}>{sortLabel(query.sort, collection)}</b>
          </span>
          <Icon name="chevron-down" size={12} strokeWidth={1.4} className={styles.chevron} />
        </summary>
        <div className={`${styles.panel} ${styles.sortPanel}`}>
          <ul className={styles.options} aria-label="Sort by">
            {sortOptionsFor(collection).map((option) => {
              const current = query.sort === option.value
              return (
                <li key={option.value}>
                  <FilterLink
                    query={withSort(query, option.value)}
                    className={styles.sortOption}
                    aria-current={current ? 'true' : undefined}
                    onNavigate={() => {
                      const details = formRef.current?.querySelector<HTMLDetailsElement>(`.${styles.sortHost}`)
                      if (details) {
                        details.open = false
                        details.querySelector('summary')?.focus()
                      }
                    }}
                  >
                    {option.label}
                    {current ? <Icon name="check" size={14} strokeWidth={1.4} /> : null}
                  </FilterLink>
                </li>
              )
            })}
          </ul>
        </div>
      </details>
    </form>
  )
}

function FacetPanel({
  facetKey,
  options,
  total,
  change,
  onToggle,
}: {
  facetKey: FacetKey
  options: FacetOption[]
  total: number
  change: (next: ListingQuery, inSession?: boolean) => void
  onToggle: (event: SyntheticEvent<HTMLDetailsElement>) => void
}) {
  const { query } = useListing()
  const title = FACET_TITLE[facetKey]
  const chosen = query[facetKey].length
  // "Clear" goes once nothing is chosen; focus moves to the first choice instead of being lost.
  const panelRef = useRef<HTMLDivElement>(null)
  const cleared = useRef(false)
  useEffect(() => {
    if (!cleared.current || chosen > 0) return
    cleared.current = false
    panelRef.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus()
  }, [chosen])
  return (
    <details name="listing-panel" className={styles.panelHost} onToggle={onToggle}>
      <summary className={chosen ? `${styles.filterButton} ${styles.filterOn}` : styles.filterButton}>
        <span>
          {title}
          {chosen ? <span className="num"> ({chosen})</span> : null}
        </span>
        <Icon name="chevron-down" size={12} strokeWidth={1.4} className={styles.chevron} />
      </summary>
      <div className={styles.panel} role="group" aria-label={title} ref={panelRef}>
        {facetKey === 'sizes' ? (
          <p className={styles.panelGuide}>
            <Link href={SIZE_GUIDE_HREF}>Size guide</Link>
          </p>
        ) : null}
        <ul className={styles.options}>
          {options.map((option) => (
            <li key={option.value}>
              <OptionRow facetKey={facetKey} option={option} change={change} />
            </li>
          ))}
        </ul>
        <div className={styles.panelFooter}>
          {chosen ? (
            <FilterLink
              query={withoutFacet(query, facetKey)}
              replace
              className={styles.panelClear}
              onNavigate={() => {
                cleared.current = true
              }}
            >
              Clear<span className="visually-hidden"> {title.toLowerCase()}</span>
            </FilterLink>
          ) : (
            <span />
          )}
          <button type="submit" className={styles.panelShow} disabled={total === 0}>
            {total === 0 ? 'No matching items' : showItemsLabel(total)}
          </button>
        </div>
      </div>
    </details>
  )
}

function Count({ n }: { n: number }) {
  return (
    <span className={`num ${styles.count}`}>
      {n}
      <span className="visually-hidden">{n === 1 ? ' item' : ' items'}</span>
    </span>
  )
}

/** One choice in a panel or the sheet: a real checkbox in a row with a box, the label, a note and the count. */
function OptionRow({
  facetKey,
  option,
  change,
}: {
  facetKey: FacetKey
  option: FacetOption
  change: (next: ListingQuery, inSession?: boolean) => void
}) {
  const { query } = useListing()
  const checked = query[facetKey].includes(option.value)
  const disabled = !checked && option.count === 0
  return (
    <label className={styles.option} data-disabled={disabled || undefined}>
      <input
        type="checkbox"
        name={FACET_PARAM[facetKey]}
        value={option.value}
        checked={checked}
        disabled={disabled}
        onChange={(event) => change(withFacetValue(query, facetKey, option.value, event.currentTarget.checked))}
        className={styles.hiddenInput}
      />
      <span className={styles.box} aria-hidden="true">
        <Icon name="check" size={12} strokeWidth={1.4} />
      </span>
      {facetKey === 'colours' && option.hex ? (
        <span className={styles.swatch} style={{ backgroundColor: option.hex }} aria-hidden="true" />
      ) : null}
      <span className={facetKey === 'sizes' ? styles.sizeLabel : styles.optionLabel}>
        {facetKey === 'prices' ? <span className="price">{option.label}</span> : <Typeset text={option.label} />}
      </span>
      {facetKey === 'sizes' ? <span className={styles.optionNote}>{option.note ?? ''}</span> : null}
      <Count n={option.count} />
    </label>
  )
}

/* ───────────── The phone sheet ───────────── */

function SheetForm({ facets, offered, total, change, hydrated }: { facets: Facets; offered: Offered; total: number } & ChangeProps) {
  const shown = (key: FacetKey) => offered.facets.includes(key)
  const { path, collection, query } = useListing()
  const sizeNote = sizeConversionNote(facets.sizes.map((o) => ({ ...o, selected: query.sizes.includes(o.value) })))

  return (
    <form
      method="get"
      action={path}
      className={styles.sheetForm}
      onSubmit={(event) => {
        if (hydrated) event.preventDefault()
      }}
    >
      <fieldset className={`${styles.sheetSection} ${styles.rowsSection}`}>
        <legend className={styles.sheetHeading}>Sort by</legend>
        <div className={styles.sortRadios}>
          {sortOptionsFor(collection).map((option) => (
            <Radio
              key={option.value}
              name="sort"
              value={option.value}
              label={option.label}
              checked={query.sort === option.value}
              onChange={() => change(withSort(query, option.value))}
              className={styles.sortRadio}
            />
          ))}
        </div>
      </fieldset>

      {shown('categories') ? <SheetRows facetKey="categories" options={facets.categories} change={change} /> : null}

      {shown('sizes') ? (
        <fieldset className={styles.sheetSection}>
          <legend className={styles.sheetHeading}>Size</legend>
          <Link href={SIZE_GUIDE_HREF} className={styles.sheetGuide}>
            Size guide
          </Link>
          <div className={styles.sizeTiles} style={{ '--letters': Math.max(...facets.sizes.map((option) => option.value.length)) } as CSSProperties}>
            {facets.sizes.map((option) => {
              const checked = query.sizes.includes(option.value)
              const disabled = !checked && option.count === 0
              return (
                <label key={option.value} className={styles.sizeTile} data-disabled={disabled || undefined}>
                  <input
                    type="checkbox"
                    name="size"
                    value={option.value}
                    checked={checked}
                    disabled={disabled}
                    onChange={(event) => change(withFacetValue(query, 'sizes', option.value, event.currentTarget.checked))}
                    className={styles.hiddenInput}
                  />
                  <span className="num">{option.value}</span>
                  {disabled ? <span className="visually-hidden">, no matching items</span> : null}
                </label>
              )
            })}
          </div>
          {sizeNote ? <p className={styles.sizeNote}>{sizeNote}</p> : null}
        </fieldset>
      ) : null}

      {shown('colours') ? (
        <fieldset className={styles.sheetSection}>
          <legend className={styles.sheetHeading}>Colour</legend>
          <div className={styles.colourTiles}>
            {facets.colours.map((option) => {
              const checked = query.colours.includes(option.value)
              const disabled = !checked && option.count === 0
              return (
                <label key={option.value} className={styles.colourTile} data-disabled={disabled || undefined}>
                  <input
                    type="checkbox"
                    name="colour"
                    value={option.value}
                    checked={checked}
                    disabled={disabled}
                    onChange={(event) => change(withFacetValue(query, 'colours', option.value, event.currentTarget.checked))}
                    className={styles.hiddenInput}
                  />
                  <span className={styles.pinked} style={{ backgroundColor: option.hex }} aria-hidden="true" />
                  <span className={styles.optionLabel}>
                    <Typeset text={option.label} />
                  </span>
                  <Count n={option.count} />
                </label>
              )
            })}
          </div>
        </fieldset>
      ) : null}

      {shown('fabrics') ? <SheetRows facetKey="fabrics" options={facets.fabrics} change={change} /> : null}
      {shown('prices') ? <SheetRows facetKey="prices" options={facets.prices} change={change} /> : null}

      {offered.sale ? (
        <div className={`${styles.sheetSection} ${styles.saleSection}`}>
          <label className={styles.saleSwitch}>
            <span>Sale only</span>
            <input
              type="checkbox"
              role="switch"
              name="sale"
              value="1"
              checked={query.sale}
              onChange={(event) => change(withSale(query, event.currentTarget.checked))}
              className={styles.switchInput}
            />
            <span className={styles.track} aria-hidden="true" />
          </label>
        </div>
      ) : null}

      {hydrated ? null : <SheetFooter total={total} count={filterCount(query)} hydrated={false} />}
    </form>
  )
}

/** A filter of the sheet as a list of rows; nothing when it has no choices. */
function SheetRows({ facetKey, options, change }: { facetKey: FacetKey; options: FacetOption[]; change: ChangeProps['change'] }) {
  if (!options.length) return null
  return (
    <fieldset className={`${styles.sheetSection} ${styles.rowsSection}`}>
      <legend className={styles.sheetHeading}>{FACET_TITLE[facetKey]}</legend>
      <ul className={styles.sheetOptions}>
        {options.map((option) => (
          <li key={option.value}>
            <OptionRow facetKey={facetKey} option={option} change={change} />
          </li>
        ))}
      </ul>
    </fieldset>
  )
}

function SheetFooter({ total, count, onDone, hydrated }: { total: number; count: number; onDone?: () => void; hydrated: boolean }) {
  const { query } = useListing()
  // "Clear all" becomes a disabled button once nothing is chosen; focus moves to "Show 18 items".
  const showRef = useRef<HTMLButtonElement>(null)
  const cleared = useRef(false)
  useEffect(() => {
    if (!cleared.current || count > 0) return
    cleared.current = false
    showRef.current?.focus()
  }, [count])
  return (
    <div className={styles.sheetActions}>
      {count > 0 ? (
        <FilterLink
          query={withoutFilters(query)}
          replace={hydrated}
          className={styles.sheetClear}
          onNavigate={() => {
            cleared.current = true
          }}
        >
          Clear all
        </FilterLink>
      ) : (
        <button type="button" className={styles.sheetClear} disabled>
          Clear all
        </button>
      )}
      {total === 0 ? (
        <button type="button" className={styles.sheetShow} disabled>
          No matching items
        </button>
      ) : hydrated ? (
        <button ref={showRef} type="button" className={styles.sheetShow} onClick={onDone}>
          {showItemsLabel(total)}
        </button>
      ) : (
        <button type="submit" className={styles.sheetShow}>
          {showItemsLabel(total)}
        </button>
      )}
    </div>
  )
}

/* ───────────────────────── Load more ───────────────────────── */

export interface LoadMoreProps {
  shown: number
  total: number
  /** The id of the product grid, to move focus to the first new item. */
  gridId: string
}

/**
 * "Showing 12 of 18 items" on the tape measure, and "Load more": a link to ?page=2 without
 * JavaScript; once interactive it adds the next items in place and moves focus to the first of them,
 * unless the customer has gone on to something else.
 */
export function LoadMore({ shown, total, gridId }: LoadMoreProps) {
  const { path, query, pending, go } = useListing()
  const hydrated = useHydrated()
  // The number of items shown when "Load more" was pressed, until the new ones arrive.
  const [loadingFrom, setLoadingFrom] = useState<number | null>(null)
  const there = useRef<() => boolean>(() => true)

  useEffect(() => {
    if (loadingFrom == null || shown <= loadingFrom) return
    const links = document.querySelectorAll<HTMLElement>(`#${gridId} article > a[href]`)
    if (there.current()) links[loadingFrom]?.focus()
    // Focus has moved to the first new item; the button is ready for the next page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoadingFrom(null)
  }, [shown, gridId, loadingFrom])

  const next = { ...query, page: query.page + 1 }
  return (
    <div className={styles.loadMore}>
      <TapeMeasure shown={shown} total={total} label={showingLabel(shown, total)} className={styles.tape} />
      {shown < total ? (
        hydrated ? (
          <Button
            variant="secondary"
            className={styles.loadMoreButton}
            loading={pending && loadingFrom != null}
            loadingLabel="Loading more"
            onClick={() => {
              setLoadingFrom(shown)
              there.current = sentFrom()
              go(next, { replace: true })
            }}
          >
            Load more
          </Button>
        ) : (
          <Button variant="secondary" href={listingHref(path, next)} className={styles.loadMoreButton}>
            Load more
          </Button>
        )
      ) : null}
    </div>
  )
}
