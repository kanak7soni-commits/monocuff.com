'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { cropStyle } from '@/lib/images'
import { searchAction } from '@/app/actions/search'
import type { ProductCardData } from '@/server/catalog'
import type { Brand } from '@/lib/site/settings'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { newThisWeekForm, searchCategoryForm } from '@/lib/rails'
import { searchTerms, scopeForState } from '@/lib/sides'
import { useOnlySide, useSide } from '@/ui/SideSwitch/side'
import { Skeleton } from '@/ui/Skeleton'
import { useWording } from '@/ui/Brand'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { Typeset } from '@/ui/Typeset'
import { WishlistButton } from '@/ui/WishlistButton'
import { Wordmark } from '@/ui/Wordmark'
import { closeSearch, openSearch, takeOpener, useSearchOpen } from './store'
import styles from './SearchDialog.module.css'

export { openSearch, closeSearch } from './store'

export interface SearchCategory {
  /** "Men’s linen shirts" */
  label: string
  href: string
  /** The number of items, while the owner shows it (Site, Menus and footer). */
  count?: number
  /** Other words customers may type for it (Catalogue, Categories), matched as its name is. */
  searchWords?: string | null
}

export interface SearchFabric {
  name: string
  href: string
  /** The photographed swatch. */
  swatch: string
}

export interface SearchDialogProps {
  /** Categories with items, across both sides, for the empty state and as matches while typing. */
  categories: SearchCategory[]
  fabrics: SearchFabric[]
  /** Shown when nothing matches, under New in's name; none while New in is hidden. */
  newIn: ProductCardData[]
  newInName: string
  /** The store's words the dialog states, from the live settings (src/server/site getSettings()). */
  words: SearchWords
}

/** What the dialog says that the office changes: the wordmark, the popular searches and how to reach customer care. */
export interface SearchWords {
  brand: Brand
  /** Product searches offered before typing and when nothing matches (Site, Menus and footer). */
  popularSearches: readonly { label: string; query: string }[]
  /** "Monday to Saturday, 10 am to 7 pm IST" */
  hours: string
  /** "+91 22 4000 1234" */
  phone: string
  phoneHref: string
  /** Null while WhatsApp is not offered: then the dialog offers a call. */
  whatsappHref: string | null
}

const Words = createContext<SearchWords | null>(null)

function useWords(): SearchWords {
  const words = useContext(Words)
  if (!words) throw new Error('The search dialog’s pieces render inside it.')
  return words
}

const DEBOUNCE_MS = 250
const MIN_QUERY = 2
interface Results {
  query: string
  /** The first few products found (searchAction returns at most six). */
  products: ProductCardData[]
  /** Every product the search finds; the results page lists them all. */
  total: number
}

/**
 * The search dialog from the Search board: the field focused with the last query kept,
 * debounced quick results (searchAction) with matching categories and fabrics, "See all
 * results", popular searches and categories before typing, and a no-results state with
 * suggestions. Opens from the header Search control, the phone menu and the "/" key; Esc, the
 * Close button and a press on the scrim close it, and focus returns to the opener. Uses the
 * path, so render it inside <Suspense>.
 */
export function SearchDialog({ categories, fabrics, newIn, newInName, words }: SearchDialogProps) {
  const open = useSearchOpen()
  const router = useRouter()
  const pathname = usePathname()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const request = useRef(0)
  const lastPath = useRef(pathname)
  const pressOnScrim = useRef(false)
  const shown = useRef(false)
  const side = useSide()
  const only = useOnlySide()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Results | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)

  // Show or hide the native modal dialog with the store.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
      shown.current = true
      document.documentElement.style.overflow = 'hidden'
      inputRef.current?.focus()
      inputRef.current?.select()
      return
    }
    if (!shown.current) return
    shown.current = false
    if (dialog.open) dialog.close()
    document.documentElement.style.overflow = ''
    const opener = takeOpener()
    if (opener?.isConnected) opener.focus({ preventScroll: true })
  }, [open])

  // The "/" key opens search from anywhere outside a field.
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      openSearch()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // Following a result closes the dialog.
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    closeSearch()
  }, [pathname])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  function search(value: string) {
    window.clearTimeout(timer.current)
    const q = value.trim()
    const id = ++request.current
    if (q.length < MIN_QUERY) {
      setResults(null)
      setLoading(false)
      setError(false)
      return
    }
    setLoading(true)
    timer.current = window.setTimeout(async () => {
      try {
        const found = await searchAction(q)
        if (request.current !== id) return
        if (found.limited) {
          setError(true)
          return
        }
        setResults({ query: found.query, products: found.products, total: Math.max(found.total ?? 0, found.products.length) })
        setError(false)
      } catch {
        if (request.current === id) setError(true)
      } finally {
        if (request.current === id) setLoading(false)
      }
    }, DEBOUNCE_MS)
  }

  function change(value: string) {
    setQuery(value)
    search(value)
  }

  function pick(value: string) {
    change(value)
    inputRef.current?.focus()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const q = query.trim()
    if (!q) return
    closeSearch()
    router.push(`/search?q=${encodeURIComponent(q)}`)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Escape') {
      // Close rather than let the search field clear itself.
      event.preventDefault()
      closeSearch()
      return
    }
    if (event.key !== 'Tab' || !dialogRef.current) return
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'),
    ).filter((element) => element.getClientRects().length > 0)
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function onScrimClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget && pressOnScrim.current) closeSearch()
    pressOnScrim.current = false
  }

  const q = query.trim()
  const showing = q.length >= MIN_QUERY ? results : null
  const status = loading
    ? ''
    : error
      ? 'Search is currently unavailable. Please try again.'
      : showing
        ? showing.products.length === 0
          ? `No results for ${showing.query}`
          : `${resultCount(showing.total)} for ${showing.query}`
        : ''

  return (
    <Words.Provider value={words}>
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-label="Search"
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault()
        closeSearch()
      }}
      onClose={() => closeSearch()}
      onPointerDown={(event) => {
        pressOnScrim.current = event.target === event.currentTarget
      }}
      onClick={onScrimClick}
    >
      <div className={styles.panel}>
        <Selvedge />
        <div className={styles.bar}>
          <Link href={only ? '/' : `/${side}`} aria-label={`${words.brand.name}, home`} className={styles.wordmark}>
            <Wordmark brand={words.brand} />
          </Link>
          <form role="search" action="/search" className={styles.form} onSubmit={submit}>
            <Icon name="search" size={20} strokeWidth={1.4} className={styles.formIcon} />
            <label htmlFor="site-search" className="visually-hidden">
              Search
            </label>
            <input
              ref={inputRef}
              id="site-search"
              className={styles.input}
              type="search"
              name="q"
              value={query}
              onChange={(event) => change(event.currentTarget.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="search"
              aria-describedby="site-search-status"
            />
            {query ? (
              <button
                type="button"
                className={styles.clear}
                onClick={() => {
                  change('')
                  inputRef.current?.focus()
                }}
              >
                Clear<span className="visually-hidden"> search</span>
              </button>
            ) : null}
          </form>
          <button type="button" className={styles.close} onClick={() => closeSearch()}>
            <Icon name="close" size={14} strokeWidth={1.4} />
            <span className={styles.closeLabel}>Close</span>
            <span className="visually-hidden"> search</span>
          </button>
        </div>

        <p id="site-search-status" role="status" className="visually-hidden">
          {status}
        </p>

        <div className={styles.body} aria-busy={loading || undefined}>
          {error ? (
            <p className={styles.error}>
              <Icon name="alert" size={16} strokeWidth={1.4} />
              Search is currently unavailable. Please try again.
            </p>
          ) : q.length < MIN_QUERY ? (
            <Idle categories={categories} onPick={pick} oneList={only !== null} />
          ) : !showing ? (
            <ResultsSkeleton />
          ) : showing.products.length === 0 ? (
            <NoResults query={showing.query} newIn={newIn} newInName={newInName} onPick={pick} />
          ) : (
            <Found results={showing} categories={categories} fabrics={fabrics} onPick={pick} dimmed={loading} matchQuery={matchQuery(showing.query, only)} />
          )}
        </div>
      </div>
    </dialog>
    </Words.Provider>
  )
}

/** The header control: a Search field-button from 1080 px, a search icon below. A plain form to /search without JavaScript. */
export function SearchButton({ className }: { className?: string }) {
  return (
    <form
      action="/search"
      className={className ? `${styles.trigger} ${className}` : styles.trigger}
      onSubmit={(event) => {
        event.preventDefault()
        openSearch(event.currentTarget.querySelector('button'))
      }}
    >
      <button type="submit" className={styles.triggerButton} aria-haspopup="dialog">
        <Icon name="search" size={20} strokeWidth={1.4} className={styles.triggerIcon} />
        <span className={styles.triggerLabel}>Search</span>
      </button>
    </form>
  )
}

/* ───────────────────────── States ───────────────────────── */

/**
 * Before anything is typed: popular searches and the customer care line, and Shop by category. With both
 * sides open, the two sides' lists side by side from 768 px. With one (`oneList`, spec/SIDES.md
 * §4.6), one list without the side's name: from 768 px it flows into two columns when it has four
 * rows or more; with three or fewer it stays one column, each row ruled, so it never reads 2 + 1.
 */
function Idle({ categories, onPick, oneList = false }: { categories: SearchCategory[]; onPick: (q: string) => void; oneList?: boolean }) {
  if (oneList) {
    return (
      <div className={styles.split}>
        <div className={styles.aside}>
          <PopularSearches onPick={onPick} />
          <AskUs />
        </div>
        <section aria-labelledby="search-categories" className={styles.section}>
          <h2 id="search-categories" className={styles.sectionTitle}>
            Shop by category
          </h2>
          <CategoryList items={categories} className={searchCategoryForm(categories.length) === 'flow' ? styles.flowColumns : styles.ruledRows} />
        </section>
      </div>
    )
  }
  const women = categories.filter((c) => c.href.startsWith('/women/'))
  const men = categories.filter((c) => c.href.startsWith('/men/'))
  return (
    <div className={styles.split}>
      <div className={styles.aside}>
        <PopularSearches onPick={onPick} />
        <AskUs />
      </div>
      <section aria-labelledby="search-categories" className={styles.section}>
        <h2 id="search-categories" className={styles.sectionTitle}>
          Shop by category
        </h2>
        <div className={styles.categoryColumns}>
          <CategoryList items={women} />
          <CategoryList items={men} />
        </div>
      </section>
    </div>
  )
}

function Found({
  results,
  categories,
  fabrics,
  onPick,
  dimmed,
  matchQuery = results.query,
}: {
  results: Results
  categories: SearchCategory[]
  fabrics: SearchFabric[]
  onPick: (q: string) => void
  dimmed: boolean
  /** The words categories and fabrics are matched against (the open side's own words dropped, SIDES.md §8.1). */
  matchQuery?: string
}) {
  const words = tokens(results.query)
  const matchWords = tokens(matchQuery)
  const matchingCategories = categories.filter((c) => matchesWords(`${c.label} ${c.searchWords ?? ''}`, matchWords)).slice(0, 4)
  const matchingFabrics = fabrics.filter((f) => matchesWords(f.name, matchWords)).slice(0, 3)
  const seeAll = `/search?q=${encodeURIComponent(results.query)}`

  return (
    <div className={`${styles.found} ${dimmed ? styles.dimmed : ''}`}>
      <div className={styles.aside}>
        {matchingCategories.length > 0 ? (
          <section aria-labelledby="search-match-categories" className={styles.section}>
            <h2 id="search-match-categories" className={styles.sectionTitle}>
              Categories
            </h2>
            <CategoryList items={matchingCategories} />
          </section>
        ) : null}
        {matchingFabrics.length > 0 ? (
          <section aria-labelledby="search-match-fabrics" className={styles.section}>
            <h2 id="search-match-fabrics" className={styles.sectionTitle}>
              Fabrics
            </h2>
            <ul className={styles.rows}>
              {matchingFabrics.map((fabric) => (
                <li key={fabric.href}>
                  <Link href={fabric.href} className={styles.row}>
                    <span className={styles.fabricName}>
                      <Image src={fabric.swatch} alt="" width={28} height={30} sizes="28px" className={styles.swatch} />
                      {fabric.name}
                    </span>
                    <span className={styles.rowMeta}>Fabric guide</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {matchingCategories.length === 0 && matchingFabrics.length === 0 ? <PopularSearches onPick={onPick} /> : null}
      </div>

      <section aria-labelledby="search-products" className={styles.section}>
        <div className={styles.productsHead}>
          <h2 id="search-products" className={styles.sectionTitle}>
            Products
          </h2>
          <Link href={seeAll} className={styles.seeAll}>
            See all {resultCount(results.total)}
          </Link>
        </div>
        <ul className={styles.cards}>
          {results.products.slice(0, 3).map((product) => (
            <li key={product.id}>
              <ResultCard product={product} words={words} />
            </li>
          ))}
        </ul>
        <ul className={styles.compactList}>
          {results.products.map((product) => (
            <li key={product.id}>
              <ResultRow product={product} words={words} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function NoResults({ query, newIn, newInName, onPick }: { query: string; newIn: ProductCardData[]; newInName: string; onPick: (q: string) => void }) {
  const words = useWording().search
  // Fewer than three new pieces: the compact rows at every width, not a card grid with empty columns (SIDES.md §4.6).
  const fewNew = newThisWeekForm(newIn.length) === 'rows'
  return (
    <div className={`${styles.split} ${styles.noResults}`}>
      <div className={styles.aside}>
        <h2 className={styles.noResultsTitle}>No results for “{query}”</h2>
        {words.text ? (
          <p className={styles.lede}>
            <InlineText text={words.text} />
          </p>
        ) : null}
        <PopularSearches onPick={onPick} />
        <AskUs ruled />
      </div>
      {newIn.length > 0 ? (
        <section aria-labelledby="search-new-in" className={styles.section}>
          <h2 id="search-new-in" className={styles.sectionTitle}>
            <Typeset text={newInName} />
          </h2>
          {fewNew ? null : (
            <ul className={styles.cards}>
              {newIn.slice(0, 3).map((product) => (
                <li key={product.id}>
                  <ResultCard product={product} words={[]} />
                </li>
              ))}
            </ul>
          )}
          <ul className={fewNew ? `${styles.compactList} ${styles.compactAlways}` : styles.compactList}>
            {newIn.slice(0, 3).map((product) => (
              <li key={product.id}>
                <ResultRow product={product} words={[]} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function ResultsSkeleton() {
  return (
    <div className={styles.found}>
      <div className={styles.aside}>
        <Skeleton lines={4} height={14} />
      </div>
      <div className={styles.skeletonCards}>
        {[0, 1, 2].map((n) => (
          <div key={n} className={styles.skeletonCard}>
            <Skeleton className={styles.skeletonImage} />
            <Skeleton lines={2} height={14} />
          </div>
        ))}
      </div>
    </div>
  )
}

/* ───────────────────────── Pieces ───────────────────────── */

/** The popular searches, as buttons that search; nothing when the office lists none. */
function PopularSearches({ onPick }: { onPick: (q: string) => void }) {
  const popular = useWords().popularSearches
  if (popular.length === 0) return null
  return (
    <section aria-labelledby="search-popular" className={styles.section}>
      <h2 id="search-popular" className={styles.sectionTitle}>
        Popular searches
      </h2>
      <ul className={styles.pills}>
        {popular.map((item, index) => (
          <li key={`${index}-${item.label}`}>
            <button type="button" className={styles.pill} onClick={() => onPick(item.query)}>
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** "Need help finding an item?": customer care's hours and a chat on WhatsApp, or a call. */
function AskUs({ ruled = false }: { ruled?: boolean }) {
  const { hours, whatsappHref, phone, phoneHref } = useWords()
  return (
    <div className={ruled ? `${styles.ask} ${styles.ruled}` : styles.ask}>
      <p className={styles.askText}>
        Need help finding an item? Our customer care team is available {hours}.
      </p>
      <a href={whatsappHref ?? phoneHref} className={styles.askLink}>
        {whatsappHref ? 'Chat with us on WhatsApp' : `Call ${phone}`}
      </a>
    </div>
  )
}

function CategoryList({ items, className }: { items: SearchCategory[]; className?: string }) {
  if (!items.length) return null
  return (
    <ul className={className ? `${styles.rows} ${className}` : styles.rows}>
      {items.map((category) => (
        <li key={category.href}>
          <Link href={category.href} className={styles.row}>
            <span>{category.label}</span>
            {category.count === undefined ? null : (
              <span className={`num ${styles.rowMeta}`}>
                {category.count}
                <span className="visually-hidden"> {category.count === 1 ? 'item' : 'items'}</span>
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  )
}

function ResultCard({ product, words }: { product: ProductCardData; words: string[] }) {
  return (
    <article className={styles.card}>
      <div className={styles.cardMedia}>
        <Link href={product.href} tabIndex={-1} aria-hidden="true" className={styles.cardImageLink}>
          <Image
            src={product.image.src} style={cropStyle(product.image)}
            alt={product.image.alt}
            width={product.image.width}
            height={product.image.height}
            sizes="(min-width: 1080px) 22vw, 30vw"
            className={styles.cardImage}
          />
        </Link>
        {/* Inside the modal dialog a toast cannot be reached, so the heart confirms by voice. */}
        <WishlistButton
          productId={product.id}
          productName={product.name}
          initiallySaved={false}
          toastOnChange={false}
          className={styles.cardHeart}
        />
      </div>
      <div className={styles.cardName}>
        <Link href={product.href} className={styles.cardLink}>
          <Typeset text={product.name} />
        </Link>
        <span className={styles.cardFabric}>{highlight(product.fabricLine, words)}</span>
      </div>
      <div className={styles.cardMeta}>
        <Price amount={product.price} was={product.priorPrice} />
        <Colours colours={product.colours} words={words} />
      </div>
    </article>
  )
}

function ResultRow({ product, words }: { product: ProductCardData; words: string[] }) {
  return (
    <Link href={product.href} className={styles.resultRow}>
      <Image src={product.image.src} style={cropStyle(product.image)} alt="" width={64} height={80} sizes="64px" className={styles.rowImage} />
      <span className={styles.rowText}>
        <span className={styles.rowName}>
          <Typeset text={product.name} />
        </span>
        <span className={styles.cardFabric}>{highlight(product.fabricLine, words)}</span>
      </span>
      <Price amount={product.price} was={product.priorPrice} size="sm" />
    </Link>
  )
}

function Colours({ colours, words }: { colours: ProductCardData['colours']; words: string[] }) {
  if (!colours.length) return null
  const names = colours.map((c) => c.name)
  // Name the colours when they explain a match ("Blue stripe and Green stripe" for "stripe"); otherwise count them.
  const text =
    names.length > 3 || (names.length > 2 && !words.length)
      ? `${names.length} colours`
      : names.length === 1
        ? names[0]!
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return (
    <span className={styles.colours}>
      <span className={styles.chips} aria-hidden="true">
        {colours.slice(0, 3).map((c, index) => (
          <span key={c.name} className={index === 0 ? `${styles.chip} ${styles.chipFirst}` : styles.chip} style={{ background: c.hex }} />
        ))}
      </span>
      <span>{highlight(text, words)}</span>
    </span>
  )
}

/* ───────────────────────── Text helpers ───────────────────────── */

/** The query categories and fabrics are matched against: as typed, or without the open side's own words (SIDES.md §8.1). */
function matchQuery(query: string, only: 'women' | 'men' | null): string {
  if (!only) return query
  const terms = searchTerms(query, scopeForState(only))
  return terms.everything ? '' : terms.text
}

/** "1 result", "12 results" */
function resultCount(n: number): string {
  return n === 1 ? '1 result' : `${n} results`
}

function tokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= MIN_QUERY)
}

/** True when every query word starts a word in the text ("shirt" matches "Oxford shirts"). */
function matchesWords(text: string, words: string[]): boolean {
  if (!words.length) return false
  const targets = text.toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return words.every((word) => {
    const stem = word.length > 3 ? word.replace(/s$/, '') : word
    return targets.some((target) => target.startsWith(stem))
  })
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Marks the words of the query in a line of text, as on the Search board. */
function highlight(text: string, words: string[]): ReactNode {
  const usable = words.filter((w) => w.length >= 3)
  if (!usable.length) return text
  const pattern = new RegExp(`(${usable.map(escapeRegExp).join('|')})`, 'gi')
  const parts = text.split(pattern)
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className={styles.mark}>
        {part}
      </mark>
    ) : (
      part
    ),
  )
}
