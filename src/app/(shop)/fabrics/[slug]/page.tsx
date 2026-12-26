import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { coverSizes, editorialImage } from '@/lib/images'
import { otherFabrics, otherFabricsForm, swatchAlt, swatchCaption } from '@/lib/site/catalogue'
import { pageMetadata } from '@/lib/metadata'
import { cardImageSizes, lowStockOf, stockLine, type LowStock } from '@/lib/product-display'
import { EMPTY_QUERY, PAGE_SIZE, parseListingQuery, sentenceName, showingLabel } from '@/lib/listing'
import { slugParams } from '@/lib/static-params'
import { breadcrumbJsonLd } from '@/lib/structured-data'
import { BOTH_OPEN } from '@/lib/sides'
import { getFabrics, listFabrics, listProducts } from '@/server/catalog'
import { getCardStock } from '@/server/editorial'
import { getSettings } from '@/server/site'
import { photographCredit } from '@/server/site/home'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { FabricCard, itemCount } from '@/ui/FabricCard'
import { JsonLd } from '@/ui/JsonLd'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Typeset } from '@/ui/Typeset'
import { ListingFrame, LoadMore } from '../../[side]/[category]/ListingControls'
import styles from '../fabrics.module.css'

/*
 * One fabric: where it is made, its weight, what it is like, a photograph of it, and the pieces
 * made in it, twelve at a time as in a collection. Prerendered for every fabric in the catalogue; an
 * unknown slug is a 404.
 */
export const instant = false

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export async function generateStaticParams() {
  // Every fabric's page, whatever the sides open (a fabric hidden with a side has its shell too, so
  // turning the side on again needs no rebuild; SIDES.md §2.5, §18.3).
  // With no fabric at all, one address that answers 404 (src/lib/static-params.ts).
  return slugParams((await listFabrics(BOTH_OPEN)).map((fabric) => fabric.slug))
}

async function fabricFor(slug: string) {
  const fabrics = await getFabrics()
  return fabrics.find((f) => f.slug === slug) ?? null
}

/** Up to 155 characters, ending on a full word. */
function clip(text: string, max = 155): string {
  if (text.length <= max) return text
  return `${text.slice(0, text.lastIndexOf(' ', max - 1)).replace(/[,;:]$/, '')}…`
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const [fabric, settings] = await Promise.all([fabricFor((await params).slug), getSettings()])
  if (!fabric) return {}
  const swatch = swatchOf(fabric)
  return pageMetadata({
    store: settings.store,
    title: fabric.searchTitle ?? `${fabric.name} fabric guide`,
    description: fabric.searchDescription ?? clip(`${fabric.name}, ${fabric.knitted ? 'made' : 'woven'} in ${fabric.origin}. ${fabric.description}`),
    path: `/fabrics/${fabric.slug}`,
    image: { ...swatch, alt: swatchAlt(fabric) },
  })
}

/** A fabric's swatch for next/image: a built-in photograph, or one from the library with its size. */
function swatchOf(fabric: { swatchImage: string; swatchWidth?: number | null; swatchHeight?: number | null }) {
  return editorialImage({ src: fabric.swatchImage, width: fabric.swatchWidth, height: fabric.swatchHeight })
}

/** The swatches of "Other fabrics" in the short form: a quarter of the row from 1080 px, a third from 768 px. */
const SHORT_SIZES = '(min-width: 1440px) 310px, (min-width: 1080px) 22vw, (min-width: 768px) 30vw, 46vw'
/** Four other fabrics: four columns from 768 px (fabrics.module.css, `.othersFour`). */
const FOUR_SIZES = '(min-width: 1440px) 310px, (min-width: 768px) 22vw, 46vw'

const COLUMNS = { phone: 2, tablet: 3, desktop: 4 } as const

const GRID_ID = 'fabric-grid'

/**
 * The products made in the fabric, in the shop's order: the first twelve, or as many pages of them as
 * the address asks for, with "Load more" while there are others, as a collection has it.
 */
async function FabricStyles({ fabric, low, searchParams }: { fabric: Parameters<typeof sentenceName>[0] & { slug: string; count: number }; low: LowStock; searchParams?: SearchParams }) {
  const asked = searchParams ? parseListingQuery(await searchParams).page : 1
  const page = Math.min(asked, Math.ceil(fabric.count / PAGE_SIZE))
  const products = await listProducts({ fabric: fabric.slug, limit: page * PAGE_SIZE })
  const stock = await getCardStock(products.map((p) => p.id))
  const grid = (
    <ProductGrid columns={COLUMNS} label={`Styles in ${sentenceName(fabric)}`}>
      {products.map((product) => (
        <ProductCard key={product.id} product={product} stockLine={stock[product.id] ? stockLine(stock[product.id]!, low) : null} sizes={cardImageSizes(COLUMNS)} />
      ))}
    </ProductGrid>
  )
  if (fabric.count <= PAGE_SIZE) return grid
  return (
    <>
      {/* Later pages repeat the first: only the plain address is indexed. */}
      {asked > 1 ? <meta name="robots" content="noindex, follow" /> : null}
      <ListingFrame path={`/fabrics/${fabric.slug}`} collection={{ kind: 'all' }} query={{ ...EMPTY_QUERY, page }} announcement={showingLabel(products.length, fabric.count)}>
        <div id={GRID_ID}>{grid}</div>
        <div className={styles.more}>
          <LoadMore shown={products.length} total={fabric.count} gridId={GRID_ID} />
        </div>
      </ListingFrame>
    </>
  )
}

export default async function FabricPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: SearchParams }) {
  // The fabrics shown (which follow the sides open) are read with the address, so the route's shared
  // shell carries their tags and a side turned off or on shows on the first visit after it.
  const [{ slug }, fabrics, settings] = await Promise.all([params, getFabrics(), getSettings()])
  const fabric = fabrics.find((f) => f.slug === slug)
  if (!fabric) notFound()
  const low = lowStockOf(settings.policies)
  const firstStyles = <FabricStyles fabric={fabric} low={low} />
  const others = otherFabrics(fabrics, fabric.slug)
  const othersForm = otherFabricsForm(others.length)
  const swatch = swatchOf(fabric)
  const caption = swatchCaption(fabric, await photographCredit(fabric.swatchImage, settings.store.name))
  // The swatch is square from 1080 px (seven twelfths of the page beside the facts) and 4 : 3 below.
  const swatchSizes = [
    coverSizes('(min-width: 1440px) 728px, (min-width: 1080px) calc(53vw - 37px)', swatch, 1),
    coverSizes('92vw', swatch, 4 / 3),
  ].join(', ')
  const crumbs = [{ label: 'Fabrics', href: '/fabrics' }, { label: fabric.name, href: `/fabrics/${fabric.slug}` }]

  return (
    <div className={`page-width ${styles.page}`}>
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
      <Breadcrumbs items={crumbs} />

      <article className={styles.story}>
        <figure className={styles.swatchFigure}>
          <div className={styles.swatch}>
            <Image
              src={swatch.src}
              width={swatch.width}
              height={swatch.height}
              alt={swatchAlt(fabric)}
              sizes={swatchSizes}
              preload
              fetchPriority="high"
              className={styles.swatchImage}
            />
          </div>
          {/* Under the swatch, never on it: a generated swatch says it is an illustration (STITCHFORD.md §2.7). */}
          {caption ? <figcaption className={styles.swatchCaption}>{caption}</figcaption> : null}
        </figure>
        <div className={styles.storyText}>
          <p className={styles.kicker}>Fabric</p>
          <h1 className={styles.title}>
            <Typeset text={fabric.name} />
          </h1>
          <p className={styles.description}>
            <Typeset text={fabric.description} />
          </p>
          <dl className={styles.facts}>
            <div>
              <dt>Origin</dt>
              <dd>
                <Typeset text={fabric.origin} />
              </dd>
            </div>
            {fabric.weight ? (
              <div>
                <dt>Weight</dt>
                <dd>
                  <Typeset text={fabric.weight} />
                </dd>
              </div>
            ) : null}
            {fabric.usedFor && fabric.count ? (
              <div>
                <dt>Used for</dt>
                <dd>
                  <Typeset text={fabric.usedFor} />
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      </article>

      <section aria-labelledby="fabric-pieces" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 id="fabric-pieces" className={styles.h2}>
            Styles in {sentenceName(fabric)}
          </h2>
          {fabric.count ? <p className={styles.count}>{itemCount(fabric.count)}</p> : null}
        </div>
        {fabric.count > PAGE_SIZE ? (
          // The first twelve are part of the static shell; the address may ask for more of them.
          <Suspense fallback={firstStyles}>
            <FabricStyles fabric={fabric} low={low} searchParams={searchParams} />
          </Suspense>
        ) : fabric.count ? (
          firstStyles
        ) : (
          <p className={styles.empty}>
            There are currently no products available in {sentenceName(fabric)}.{' '}
            <Link href="/fabrics">Explore our other fabrics</Link>, or <Link href="/help/contact">contact customer care</Link> for assistance.
          </p>
        )}
      </section>

      {othersForm.kind === 'short' ? (
        // One to three: the heading, a note and the link take the columns the swatches leave (SIDES.md §9, the home band's short form).
        <section aria-labelledby="fabric-others" className={`${styles.section} ${styles.short}`} data-count={othersForm.count}>
          <div className={styles.shortHead}>
            <h2 id="fabric-others" className={styles.h2}>
              Other fabrics
            </h2>
            <p className={styles.shortNote}>Compare the feel, weight and origin of our other fabrics.</p>
            <Link href="/fabrics" className={styles.textLink}>
              All fabrics ({fabrics.length})
            </Link>
          </div>
          <ul role="list" className={`${styles.grid} ${styles.shortGrid}`}>
            {others.map((other) => (
              <li key={other.slug}>
                <FabricCard fabric={other} sizes={SHORT_SIZES} />
              </li>
            ))}
          </ul>
        </section>
      ) : othersForm.kind === 'four' ? (
        <section aria-labelledby="fabric-others" className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 id="fabric-others" className={styles.h2}>
              Other fabrics
            </h2>
            <Link href="/fabrics" className={styles.textLink}>
              All fabrics ({fabrics.length})
            </Link>
          </div>
          <ul role="list" className={`${styles.grid} ${styles.othersFour}`}>
            {others.map((other) => (
              <li key={other.slug}>
                <FabricCard fabric={other} sizes={FOUR_SIZES} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
