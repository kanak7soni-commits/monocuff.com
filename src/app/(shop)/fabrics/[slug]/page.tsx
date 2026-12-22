import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { coverSizes, editorialImage } from '@/lib/images'
import { otherFabricsForm, swatchAlt, swatchCaption } from '@/lib/site/catalogue'
import { pageMetadata } from '@/lib/metadata'
import { cardImageSizes, lowStockOf, stockLine } from '@/lib/product-display'
import { nameInSentence } from '@/lib/listing'
import { slugParams } from '@/lib/static-params'
import { breadcrumbJsonLd } from '@/lib/structured-data'
import { BOTH_OPEN } from '@/lib/sides'
import { getFabrics, listFabrics, listProducts } from '@/server/catalog'
import { getCardStock } from '@/server/editorial'
import { getSettings } from '@/server/site'
import { photographCredit } from '@/server/site/home'
import { getShopScope } from '@/server/site/sides'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { FabricCard, itemCount } from '@/ui/FabricCard'
import { JsonLd } from '@/ui/JsonLd'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Typeset } from '@/ui/Typeset'
import styles from '../fabrics.module.css'

/*
 * One fabric: where it is woven, its weight, what it is like, a photograph of it, and the pieces
 * made in it. Prerendered for every fabric in the catalogue; an unknown slug is a 404.
 */
export const instant = false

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
    siteName: settings.store.name,
    title: `${fabric.name} fabric guide`,
    description: clip(`${fabric.name}, woven in ${fabric.origin}. ${fabric.description}`),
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


export default async function FabricPage({ params }: { params: Promise<{ slug: string }> }) {
  // The fabrics shown (which follow the sides open) are read with the address, so the route's shared
  // shell carries their tags and a side turned off or on shows on the first visit after it.
  const [{ slug }, fabrics, scope, settings] = await Promise.all([params, getFabrics(), getShopScope(), getSettings()])
  const products = await listProducts({ fabric: slug })
  const fabric = fabrics.find((f) => f.slug === slug)
  if (!fabric) notFound()
  const stock = await getCardStock(products.map((p) => p.id))
  const low = lowStockOf(settings.policies)
  const others = fabrics.filter((f) => f.slug !== fabric.slug)
  const othersForm = otherFabricsForm(others.length, { designed: scope.only !== null })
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
              <dd>{fabric.origin}</dd>
            </div>
            {fabric.weight ? (
              <div>
                <dt>Weight</dt>
                <dd>{fabric.weight}</dd>
              </div>
            ) : null}
            {fabric.usedFor && products.length ? (
              <div>
                <dt>Used for</dt>
                <dd>{fabric.usedFor}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </article>

      <section aria-labelledby="fabric-pieces" className={styles.section}>
        <div className={styles.sectionHead}>
          <h2 id="fabric-pieces" className={styles.h2}>
            Styles in {nameInSentence(fabric.name)}
          </h2>
          {products.length ? <p className={styles.count}>{itemCount(products.length)}</p> : null}
        </div>
        {products.length ? (
          <ProductGrid columns={COLUMNS} label={`Styles in ${nameInSentence(fabric.name)}`}>
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                stockLine={stock[product.id] ? stockLine(stock[product.id]!, low) : null}
                sizes={cardImageSizes(COLUMNS)}
              />
            ))}
          </ProductGrid>
        ) : (
          <p className={styles.empty}>
            There are currently no products available in {nameInSentence(fabric.name)}.{' '}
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
      ) : others.length ? (
        <section aria-labelledby="fabric-others" className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 id="fabric-others" className={styles.h2}>
              Other fabrics
            </h2>
            <Link href="/fabrics" className={styles.textLink}>
              All fabrics ({fabrics.length})
            </Link>
          </div>
          <ul role="list" className={othersForm.kind === 'four' ? `${styles.grid} ${styles.othersFour}` : styles.grid}>
            {others.map((other) => (
              <li key={other.slug}>
                <FabricCard fabric={other} sizes={othersForm.kind === 'four' ? FOUR_SIZES : undefined} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
