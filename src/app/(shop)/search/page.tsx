import type { Metadata } from 'next'
import Form from 'next/form'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { cropStyle } from '@/lib/images'
import { itemCount } from '@/lib/listing'
import { pageMetadata } from '@/lib/metadata'
import { cardImageSizes } from '@/lib/product-display'
import { getCategories, listProducts, searchProducts, type ProductCardData } from '@/server/catalog'
import { countSearchResults, searchesThatFind } from '@/server/listing'
import { getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { getStandingCollection } from '@/server/standing-collections'
import { derivedSettings } from '@/lib/site/settings'
import { newThisWeekForm, searchCategoryForm } from '@/lib/rails'
import { matchesSearch, typedSearch } from '@/lib/search-words'
import { searchDescription, searchLede, searchTerms, type ShopScope } from '@/lib/sides'
import type { Side } from '@/theme/store'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { SearchField } from './SearchField'
import { InlineText } from '@/ui/ContentPage/InlineText'
import styles from './search.module.css'

/*
 * The search results page (/search?q=linen), from the Search board: the search form, the query
 * and how many items it found, the results as product cards, and when nothing matches, a hint,
 * popular searches, the categories and what is new. The address carries the query, so the whole
 * view streams in behind a placeholder of the same shape. Kept out of search engines.
 *
 * While the shop sells one side (spec/SIDES.md §8): the lede and the description name no pair of
 * sides, the categories are one list without the side's name (two columns where today's two lists
 * stood side by side, from four rows; one ruled column for three or fewer), popular searches that
 * find nothing are not offered, and "New in" with fewer than three items is a list of
 * compact rows. With both sides open the page is exactly as built. "New in" lists the items marked
 * new, as the collection does, not the week's arrivals.
 */

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** The results page lists at most this many; the heading still gives the full count. */
const RESULTS_LIMIT = 60

function queryOf(params: Record<string, string | string[] | undefined>): string {
  return typedSearch(Array.isArray(params.q) ? params.q[0] : params.q)
}

// A fixed title, so the page has one from its first byte (the query is in the heading).
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Search',
    description: searchDescription(settings.store.name),
    path: '/search',
    noIndex: true,
    store: settings.store,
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
  const [params, scope] = await Promise.all([searchParams, getShopScope()])
  const q = queryOf(params)
  if (q.length < 2) {
    return (
      <>
        <SearchForm query={q} />
        <header className={styles.header}>
          <h1 className={styles.title}>Search</h1>
          <p className={styles.count}>
            {q ? 'Please enter at least two letters to search.' : searchLede()}
          </p>
        </header>
        <Suggestions query={null} scope={scope} />
      </>
    )
  }

  const [results, total] = await Promise.all([searchProducts(q, RESULTS_LIMIT), countSearchResults(q)])
  const found = Math.max(total, results.length)

  if (results.length === 0) {
    const words = (await getSettings()).words.search
    return (
      <>
        <SearchForm query={q} />
        <header className={styles.header}>
          <h1 className={styles.title}>No results for “{q}”</h1>
          {words.text ? (
            <p className={styles.count}>
              <InlineText text={words.text} />
            </p>
          ) : null}
        </header>
        <Suggestions query={q} scope={scope} />
      </>
    )
  }

  const categories = await matchingCategories(q, scope)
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
                  <Typeset text={c.label} />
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
          Showing the first {results.length} of {itemCount(found)}. Add another word to refine your search.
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

/** A category's label in search: "Men’s linen shirts" with both sides open, "Linen shirts" with one (§3). */
function categoryLabel(side: Side, name: string, scope: ShopScope): string {
  return scope.only ? name : `${side === 'men' ? 'Men’s' : 'Women’s'} ${name.toLowerCase()}`
}

/**
 * Categories whose names or search words match the search, on the sides open, with how many items each holds. With
 * one side open the side's own words are dropped from the query first (§8.1), so "men’s linen"
 * still finds Linen shirts in a men's shop, and a query of nothing else lists them all.
 */
async function matchingCategories(q: string, scope: ShopScope) {
  const terms = searchTerms(q, scope)
  const lists = await Promise.all(scope.open.map((side) => getCategories(side, scope)))
  return scope.open.flatMap((side, index) =>
    lists[index]!.filter((c) => c.count > 0)
      .map((c) => ({ label: categoryLabel(side, c.name, scope), href: `/${side}/${c.slug}`, count: c.count, searchWords: c.searchWords }))
      .filter((c) => terms.everything || matchesSearch(`${c.label} ${c.searchWords ?? ''}`, terms.text)),
  )
}

/** Popular searches, the customer care line, the categories and what is new: for an empty or unmatched search. */
async function Suggestions({ query, scope }: { query: string | null; scope: ShopScope }) {
  const newInCollection = await getStandingCollection('new-in')
  const [lists, newIn, settings] = await Promise.all([
    Promise.all(scope.open.map((side) => getCategories(side, scope))),
    newInCollection.hidden ? [] : listProducts({ isNew: true, limit: 3 }, scope),
    getSettings(),
  ])
  // Product searches offered when nothing matches, as in the search dialog (Site, Menus and footer).
  // With one side open, only those that find something in the shop as it is (§4.6).
  const popular = scope.only ? await searchesThatFind(settings.menus.popularSearches, scope) : settings.menus.popularSearches
  // The search just made is not offered again; with nothing left to offer, the heading goes too.
  const offered = popular.filter((p) => p.query !== query?.toLowerCase())
  const { whatsappHref, phoneHref, hours } = derivedSettings(settings)
  const oneList = scope.only ? (lists[0] ?? []).filter((c) => c.count > 0) : null
  // A shop whose first products are still to come has no category to list, so no heading either.
  const anyCategory = lists.some((list) => list.some((c) => c.count > 0))

  return (
    <div className={styles.suggestions}>
      <div className={styles.aside}>
        {offered.length ? (
          <section aria-labelledby="search-page-popular">
            <h2 id="search-page-popular" className={styles.label}>
              Popular searches
            </h2>
            <ul className={styles.pills}>
              {offered.map((p, index) => (
                <li key={`${index}-${p.query}`}>
                  <Link href={`/search?q=${encodeURIComponent(p.query)}`} className={styles.pill}>
                    <Typeset text={p.label} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {anyCategory ? (
          <section aria-labelledby="search-page-shop-by-category" className={styles.shopBy}>
            <h2 id="search-page-shop-by-category" className={styles.label}>
              Shop by category
            </h2>
            {oneList && scope.only ? (
              // One side open: one list, named by the heading. Four rows or more flow into two columns
              // where the two sides' lists stood; three or fewer stay one column, ruled, never 2 + 1.
              <ul className={`${styles.rows} ${searchCategoryForm(oneList.length) === 'flow' ? styles.flowColumns : styles.ruledRows}`}>
                {oneList.map((c) => (
                  <CategoryRow key={c.slug} side={scope.only!} slug={c.slug} label={c.name} count={c.count} />
                ))}
              </ul>
            ) : (
              <div className={styles.sideColumns}>
                {scope.open.map((side, index) => (
                  <ul key={side} className={styles.rows} aria-label={side === 'men' ? 'Men' : 'Women'}>
                    {lists[index]!
                      .filter((c) => c.count > 0)
                      .map((c) => (
                        <CategoryRow
                          key={c.slug}
                          side={side}
                          slug={c.slug}
                          // The side's word and the name as separate text, exactly as the page has always set them.
                          label={
                            <>
                              {side === 'men' ? 'Men’s' : 'Women’s'} {c.name.toLowerCase()}
                            </>
                          }
                          count={c.count}
                        />
                      ))}
                  </ul>
                ))}
              </div>
            )}
          </section>
        ) : null}

        <div className={styles.ask}>
          <p className={styles.askText}>
            <Typeset text={`Need help finding an item? Our customer care team is available ${hours}.`} />
          </p>
          <a href={whatsappHref ?? phoneHref} className={styles.askLink}>
            <Typeset text={whatsappHref ? 'Chat with us on WhatsApp' : `Call ${settings.contact.clientServices.phone}`} />
          </a>
        </div>
      </div>

      {newIn.length ? (
        <section aria-labelledby="search-page-new" className={styles.newIn}>
          <h2 id="search-page-new" className={styles.label}>
            <Typeset text={newInCollection.name} />
          </h2>
          {newThisWeekForm(newIn.length) === 'rows' ? (
            // Fewer than three: compact rows at every width, not a card grid with empty columns (§4.6, decision 31).
            <ul className={styles.newRows} aria-label={newInCollection.name}>
              {newIn.map((product) => (
                <li key={product.id}>
                  <NewRow product={product} />
                </li>
              ))}
            </ul>
          ) : (
            <ProductGrid label={newInCollection.name} columns={{ phone: 2, tablet: 3, desktop: 3 }}>
              {/* On a desktop this row is in view as the page opens (the largest photographs on it). */}
              {newIn.map((product) => (
                <ProductCard key={product.id} product={product} eager sizes="(min-width: 1440px) 230px, (min-width: 1080px) 17vw, (min-width: 768px) 30vw, 46vw" />
              ))}
            </ProductGrid>
          )}
        </section>
      ) : null}
    </div>
  )
}

function CategoryRow({ side, slug, label, count }: { side: Side; slug: string; label: ReactNode; count: number }) {
  return (
    <li>
      <Link href={`/${side}/${slug}`} className={styles.row}>
        <span>{label}</span>
        <span className={`num ${styles.rowCount}`}>
          {count}
          <span className="visually-hidden">{count === 1 ? ' item' : ' items'}</span>
        </span>
      </Link>
    </li>
  )
}

/** A new piece as a compact row: the photograph (64 × 96), the name, the fabric and the price, as in the search dialog. */
function NewRow({ product }: { product: ProductCardData }) {
  return (
    <Link href={product.href} className={styles.newRow}>
      <Image src={product.image.src} style={cropStyle(product.image)} alt="" width={64} height={80} sizes="64px" loading="eager" className={styles.newRowImage} />
      <span className={styles.newRowText}>
        <span className={styles.newRowName}>
          <Typeset text={product.name} />
        </span>
        <span className={styles.newRowFabric}>
          <Typeset text={product.fabricLine} />
        </span>
      </span>
      <Price amount={product.price} was={product.priorPrice} size="sm" />
    </Link>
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
