import type { Metadata } from 'next'
import Form from 'next/form'
import Link from 'next/link'
import { Suspense } from 'react'
import { itemCount, matchesSearch } from '@/lib/listing'
import { pageMetadata } from '@/lib/metadata'
import { cardImageSizes } from '@/lib/product-display'
import { getCategories, listProducts, searchProducts } from '@/server/catalog'
import { countSearchResults } from '@/server/listing'
import { getSettings } from '@/server/site'
import { derivedSettings } from '@/lib/site/settings'
import type { Side } from '@/theme/store'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Skeleton } from '@/ui/Skeleton'
import { SearchField } from './SearchField'
import styles from './search.module.css'

/*
 * The search results page (/search?q=trench), from the Search board: the search form, the query
 * and how many items it found, the results as product cards, and when nothing matches, a hint,
 * popular searches, the categories and what is new. The address carries the query, so the whole
 * view streams in behind a placeholder of the same shape. Kept out of search engines.
 */

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** The results page lists at most this many; the heading still gives the full count. */
const RESULTS_LIMIT = 60

function queryOf(params: Record<string, string | string[] | undefined>): string {
  const raw = params.q
  const value = Array.isArray(raw) ? raw[0] : raw
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
}

// A fixed title, so the page has one from its first byte (the query is in the heading).
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Search',
    description: `Search ${settings.store.name} for coats, knitwear, tailoring and accessories, across women and men.`,
    path: '/search',
    noIndex: true,
    siteName: settings.store.name,
    sides: settings.sides,
  })
}

export default function SearchPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className={`page-width ${styles.page}`}>
      <Suspense fallback={<SearchSkeleton />}>
        <SearchView searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function SearchView({ searchParams }: { searchParams: SearchParams }) {
  const q = queryOf(await searchParams)
  if (q.length < 2) {
    return (
      <>
        <SearchForm query={q} />
        <header className={styles.header}>
          <h1 className={styles.title}>Search</h1>
          <p className={styles.count}>
            {q ? 'Type at least two letters to search.' : 'Search by name, fabric or colour, across women and men.'}
          </p>
        </header>
        <Suggestions query={null} />
      </>
    )
  }

  const [results, total] = await Promise.all([searchProducts(q, RESULTS_LIMIT), countSearchResults(q)])
  const found = Math.max(total, results.length)

  if (results.length === 0) {
    return (
      <>
        <SearchForm query={q} />
        <header className={styles.header}>
          <h1 className={styles.title}>No results for “{q}”</h1>
          <p className={styles.count}>Check the spelling, or try a broader word such as coat or jacket.</p>
        </header>
        <Suggestions query={q} />
      </>
    )
  }

  const categories = await matchingCategories(q)
  return (
    <>
      <SearchForm query={q} />
      <header className={styles.header}>
        <h1 className={styles.title}>Results for “{q}”</h1>
        <p className={styles.count}>
          {itemCount(found)}
        </p>
      </header>
      {categories.length ? (
        <nav aria-labelledby="search-page-categories" className={styles.categories}>
          <h2 id="search-page-categories" className={styles.label}>
            Categories
          </h2>
          <ul className={styles.categoryList}>
            {categories.map((c) => (
              <li key={c.href}>
                <Link href={c.href} className={styles.categoryLink}>
                  {c.label}
                  <span className={`num ${styles.categoryCount}`}>
                    {c.count}
                    <span className="visually-hidden">{c.count === 1 ? ' item' : ' items'}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <h2 className="visually-hidden">Products</h2>
      <ProductGrid label={`Results for ${q}`} className={styles.grid}>
        {results.map((product, index) => (
          <ProductCard key={product.id} product={product} priority={index === 0} eager={index > 0 && index < 3} sizes={cardImageSizes()} />
        ))}
      </ProductGrid>
      {found > results.length ? (
        <p className={styles.more}>
          Showing the first {results.length} of {itemCount(found)}. Add a word to narrow the search.
        </p>
      ) : null}
    </>
  )
}

/** The search field, kept filled in with the query. A plain GET form, so it works before the page is interactive. */
function SearchForm({ query }: { query: string }) {
  return (
    <Form action="/search" role="search" className={styles.form} aria-label="Search the shop">
      <div className={styles.field}>
        <label htmlFor="search-page-field" className="visually-hidden">
          Search
        </label>
        <Icon name="search" size={20} strokeWidth={1.4} className={styles.fieldIcon} />
        <SearchField
          id="search-page-field"
          className={styles.input}
          type="search"
          name="q"
          query={query}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={80}
        />
      </div>
      <Button type="submit" variant="secondary" className={styles.submit}>
        Search
      </Button>
    </Form>
  )
}

/** Categories whose names match the search, on both sides, with how many items each holds. */
async function matchingCategories(q: string) {
  const sides: Side[] = ['women', 'men']
  const lists = await Promise.all(sides.map((side) => getCategories(side)))
  return sides.flatMap((side, index) =>
    lists[index]!.filter((c) => c.count > 0)
      .map((c) => ({ label: `${side === 'men' ? 'Men’s' : 'Women’s'} ${c.name.toLowerCase()}`, href: `/${side}/${c.slug}`, count: c.count }))
      .filter((c) => matchesSearch(c.label, q)),
  )
}

/** Popular searches, a client advisor, the categories and what is new: for an empty or unmatched search. */
async function Suggestions({ query }: { query: string | null }) {
  const sides: Side[] = ['women', 'men']
  const [women, men, newIn, settings] = await Promise.all([getCategories('women'), getCategories('men'), listProducts({ isNew: true, limit: 3 }), getSettings()])
  const lists = { women, men }
  // Product searches offered when nothing matches, as in the search dialog (Site, Menus and footer).
  const popular = settings.menus.popularSearches
  const { hours } = settings.contact.clientServices
  const { whatsappHref } = derivedSettings(settings)

  return (
    <div className={styles.suggestions}>
      <div className={styles.aside}>
        <section aria-labelledby="search-page-popular">
          <h2 id="search-page-popular" className={styles.label}>
            Popular searches
          </h2>
          <ul className={styles.pills}>
            {popular.filter((p) => p.query !== query?.toLowerCase()).map((p, index) => (
              <li key={`${index}-${p.query}`}>
                <Link href={`/search?q=${encodeURIComponent(p.query)}`} className={styles.pill}>
                  {p.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/gift-cards" className={styles.pill}>
                Gift cards
              </Link>
            </li>
          </ul>
        </section>

        <section aria-labelledby="search-page-shop-by-category" className={styles.shopBy}>
          <h2 id="search-page-shop-by-category" className={styles.label}>
            Shop by category
          </h2>
          <div className={styles.sideColumns}>
            {sides.map((side) => (
              <ul key={side} className={styles.rows} aria-label={side === 'men' ? 'Men' : 'Women'}>
                {lists[side]
                  .filter((c) => c.count > 0)
                  .map((c) => (
                    <li key={c.slug}>
                      <Link href={`/${side}/${c.slug}`} className={styles.row}>
                        <span>
                          {side === 'men' ? 'Men’s' : 'Women’s'} {c.name.toLowerCase()}
                        </span>
                        <span className={`num ${styles.rowCount}`}>
                          {c.count}
                          <span className="visually-hidden">{c.count === 1 ? ' item' : ' items'}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
              </ul>
            ))}
          </div>
        </section>

        <div className={styles.advisor}>
          <p className={styles.advisorText}>Looking for something specific? A client advisor can help, {hours}.</p>
          <a href={whatsappHref} className={styles.advisorLink}>
            Chat with a client advisor on WhatsApp
          </a>
        </div>
      </div>

      {newIn.length ? (
        <section aria-labelledby="search-page-new" className={styles.newIn}>
          <h2 id="search-page-new" className={styles.label}>
            New this week
          </h2>
          <ProductGrid label="New this week" columns={{ phone: 2, tablet: 3, desktop: 3 }}>
            {/* On a desktop this row is in view as the page opens (the largest photographs on it). */}
            {newIn.map((product) => (
              <ProductCard key={product.id} product={product} eager sizes="(min-width: 1440px) 230px, (min-width: 1080px) 17vw, (min-width: 768px) 30vw, 46vw" />
            ))}
          </ProductGrid>
        </section>
      ) : null}
    </div>
  )
}

function SearchSkeleton() {
  return (
    <div aria-busy="true">
      <div className={styles.form} aria-hidden="true">
        <Skeleton height={52} />
      </div>
      <div className={styles.header} aria-hidden="true">
        <div className={styles.skeletonTitle}>
          <Skeleton width="min(520px, 80%)" height="100%" />
        </div>
        <div className={styles.skeletonCount}>
          <Skeleton width={80} height={16} />
        </div>
      </div>
      <div className={styles.skeletonGrid} aria-hidden="true">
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
