import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, unstable_rethrow } from 'next/navigation'
import { Suspense } from 'react'

import { ILLUSTRATION_NOTE, isIllustration } from '@/lib/images'
import { pageMetadata } from '@/lib/metadata'
import { formatINR } from '@/lib/money'
import { cardImageSizes, pinCheckDelivery, stockLine, type PinCheckDelivery } from '@/lib/product-display'
import {
  careLabelLines,
  careSummary,
  deliveryParagraphs,
  garmentWord,
  genericName,
  madeInLabel,
  netQuantity,
  productCrumbs,
  sizesDeclaration,
  withIllustrationNotes,
} from '@/lib/product-page'
import { modelNote } from '@/lib/size-chart'
import { brandOf, derivedSettings, type SiteSettings } from '@/lib/site/settings'
import { slugParams } from '@/lib/static-params'
import { breadcrumbJsonLd, productJsonLd } from '@/lib/structured-data'
import { getAllProductSlugs, getProduct, getStock, type ProductCardData, type ProductData } from '@/server/catalog'
import { getOfferLines } from '@/server/discounts'
import { getCardStock } from '@/server/editorial'
import { getCompleteTheLook, getImageColours, getYouMayAlsoLike } from '@/server/related'
import { getProductReviews, type ReviewView } from '@/server/reviews'
import { getSavedPin } from '@/server/shopper'
import { getSettings, getSizeCharts } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { getWishlistProductIds } from '@/server/wishlist'
import { railPlan, type RailPlan } from '@/lib/rails'
import { Accordion, type AccordionItem } from '@/ui/Accordion'
import { Breadcrumbs } from '@/ui/Breadcrumbs'
import { BuyBox, ProductChoiceProvider, SizeGuideLink, type BuyBoxProduct } from '@/ui/BuyBox'
import { CareSymbol } from '@/ui/CareSymbol'
import { Icon } from '@/ui/Icon'
import { JsonLd } from '@/ui/JsonLd'
import { PinCheck } from '@/ui/PinCheck'
import { Price } from '@/ui/Price'
import { ProductCard } from '@/ui/ProductCard'
import { ProductGrid } from '@/ui/ProductGrid'
import { Typeset } from '@/ui/Typeset'
import { Measure } from '@/ui/Typeset/Measure'
import { railParts, railSection } from '@/ui/RailForms'
import { RatingLink, Reviews } from '@/ui/Reviews'
import type { SizeHelp } from '@/ui/SizeGuideDrawer'
import { Wordmark } from '@/ui/Wordmark'
import { WovenLabel } from '@/ui/WovenLabel'
import { OpenOnDesktop, ProductPhotos, type ProductPhoto } from './ProductPhotos'
import styles from './product.module.css'

/*
 * A product page: /products/the-oxford-shirt (Product and MProduct boards).
 *
 * Every product is prerendered. The static shell holds the gallery, the name and price, the buy
 * box (sizes without stock notes), the delivery and returns rows, the accordions and both rails.
 * Live stock and the viewer's wishlist stream into the buy box, with the Product structured data
 * (its availability needs stock); the PIN code of a signed-in customer's saved address streams
 * into the delivery check. An unknown product is answered with a real 404 by src/proxy.ts, before
 * the shared shell could go out with a 200 (streaming guide, "Status codes"); the check here
 * covers a product withdrawn within the proxy's minute.
 */
export const instant = false

export async function generateStaticParams() {
  // Every active product's address, whatever the sides open: a shell exists for a side that is off
  // too, so turning it on again needs no rebuild (SIDES.md §2.5, §18.3).
  // With none active (every product archived), one address that answers 404 (src/lib/static-params.ts).
  return slugParams(await getAllProductSlugs())
}

type Params = Promise<{ slug: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params
  const [product, settings] = await Promise.all([getProduct(slug), getSettings()])
  if (!product) return {}
  const main = product.images.find((i) => i.role === 'main') ?? product.images[0]
  return pageMetadata({
    title: `${product.name} ${product.fabricLine}`,
    description: product.summary,
    path: `/products/${product.slug}`,
    image: main ? { src: main.src, width: main.width, height: main.height, alt: main.alt } : undefined,
    store: settings.store,
  })
}

export default async function ProductPage({ params }: { params: Params }) {
  // The size charts are read together with the address, not after it, so the route's shared shell
  // (/products/[slug]) carries their tag too and a change in Catalogue, Size guide shows in the
  // drawer on the first visit after it (src/server/site/README.md, "the route's shared shell").
  // The shop's scope is read with it too, so the shell carries `site:sides` and a side turned off or
  // on shows on the first visit after it.
  const [{ slug }, charts, scope] = await Promise.all([params, getSizeCharts(), getShopScope()])
  const [product, settings] = await Promise.all([getProduct(slug), getSettings()])
  if (!product) notFound()
  // The store's promises and contact details now (Settings in the office), cached in the static shell;
  // the size charts as edited in Catalogue, Size guide (the drawer, the size finder and the size line follow them).
  const { policies } = settings
  const { whatsappHref, phoneHref } = derivedSettings(settings)
  const help: SizeHelp = { whatsappHref, phone: settings.contact.clientServices.phone, phoneHref, charts }
  const delivery = pinCheckDelivery(settings)

  const rated = product.rating !== null && product.reviewCount > 0
  const [look, alsoLike, imageColours, offers, reviews] = await Promise.all([
    getCompleteTheLook(product.slug),
    getYouMayAlsoLike(product.slug),
    getImageColours(product.id),
    getOfferLines(product.id),
    rated ? getProductReviews(product.id) : null,
  ])
  // The short-row rule (SIDES.md §7.1): a rail never leaves an empty column. Complete the look
  // follows it in every shop, both sides open or one (three pieces on a phone: the first across both
  // columns, then a pair; two on a tablet or desktop: the heading takes the free columns). You may
  // also like follows it while the shop sells one side, where a lone piece stands beside its second
  // photograph from 1080 px.
  const designed = scope.only !== null
  const lone = designed && alsoLike.items.length === 1 ? await getProduct(alsoLike.items[0]!.slug, scope) : null
  const loneSecond = lone?.images.find((i) => i.role === 'gallery') ?? null
  const lookPlan = railPlan('look', look.length)
  const alsoPlan = railPlan('alsoLike', alsoLike.items.length, { designed, secondPhoto: Boolean(loneSecond) })
  const lookForm = railSection(lookPlan)
  const alsoForm = railSection(alsoPlan)
  const railStock = await getCardStock([...look, ...alsoLike.items].map((card) => card.id))

  const crumbs = productCrumbs(product, scope)
  const garment = garmentWord(product.category.slug, product.sizeSystem)
  // The drawing shows the cut, not a colour, so it stays in the gallery whichever colour is chosen.
  // A generated flat-lay says it is an illustration under each colour's first frame (STITCHFORD.md §2.7).
  const photos: ProductPhoto[] = withIllustrationNotes(
    product.images.map((image) => ({
      ...image,
      colourId: image.role === 'flat' ? null : (imageColours[image.src] ?? null),
    })),
    isIllustration,
    ILLUSTRATION_NOTE,
  )
  const photographed = product.colours.map((c) => c.id).filter((id) => photos.some((p) => p.colourId === id))
  const model = product.details.model ?? null
  const measurements = product.details.measurements ?? null
  const box: BuyBoxProduct = {
    id: product.id,
    name: product.name,
    price: product.price,
    sizeSystem: product.sizeSystem,
    sizes: product.sizes,
    colours: product.colours,
    variants: product.variants.map(({ id, colourId, size }) => ({ id, colourId, size })),
    swatchImage: product.fabric?.swatchImage ?? null,
    fitNote: product.details.fit ?? null,
    guideNote: product.details.guideNote ?? null,
    model: model ? { heightCm: model.heightCm, size: model.size } : null,
    measurements,
    garment,
    photographedColourIds: photographed,
    image: (product.images.find((i) => i.role === 'main') ?? product.images[0])?.src ?? '',
  }
  const sideCrumbs = crumbs.slice(0, -1)

  return (
    <ProductChoiceProvider initialColourId={product.colours[0]?.id ?? 0}>
      <div className={`page-width ${styles.page}`}>
        <JsonLd data={breadcrumbJsonLd(crumbs)} />
        <Breadcrumbs items={crumbs} className={styles.crumbs} />

        <div className={styles.layout}>
          <ProductPhotos
            productName={product.name}
            photos={photos}
            colourOrder={product.colours.map((c) => c.id)}
            modelNote={modelNote(model)}
            measurements={measurements}
            measuredSize={model?.size ?? product.sizes[Math.floor((product.sizes.length - 1) / 2)] ?? null}
            className={styles.gallery}
          />

          <div className={styles.buy}>
            <div className={styles.head}>
              <div className={styles.headRow}>
                <nav aria-label="Breadcrumb" className={styles.phoneCrumbs}>
                  {sideCrumbs.map((crumb, index) => (
                    <span key={crumb.label}>
                      {index > 0 ? <span aria-hidden="true"> / </span> : null}
                      <Link href={crumb.href ?? '/'}>{crumb.label}</Link>
                    </span>
                  ))}
                </nav>
                <WovenLabel className={styles.woven}>{madeInLabel(product.details.countryOfOrigin)}</WovenLabel>
              </div>
              <h1 className={styles.name}>
                <Typeset text={product.name} />{' '}
                <span className={styles.fabricLine}>{product.fabricLine}</span>
              </h1>
              <p className={styles.priceBlock}>
                <Price amount={product.price} was={product.priorPrice} size="lg" className={styles.price} />
                <span className={styles.small}>Inclusive of all taxes</span>
              </p>
              {rated ? <RatingLink rating={product.rating!} count={product.reviewCount} className={styles.rating} /> : null}
              {offers.length ? (
                <div className={styles.offers}>
                  {offers.map((offer) => (
                    <p key={offer} className={styles.offer}>
                      <Typeset text={offer} />
                    </p>
                  ))}
                  <p className={styles.small}>Applied automatically in your bag.</p>
                </div>
              ) : null}
            </div>

            <Suspense fallback={<BuyBox product={box} stock={null} help={help} />}>
              <LiveBuyBox product={product} box={box} help={help} settings={settings} reviews={reviews?.reviews ?? []} />
            </Suspense>

            <section aria-label="Delivery and returns" className={styles.service}>
              <div className={styles.serviceRow}>
                <Suspense fallback={<PinCheck delivery={delivery} />}>
                  <SavedPinCheck delivery={delivery} />
                </Suspense>
              </div>
              <div className={`${styles.serviceRow} ${styles.serviceLine}`}>
                <Icon name="return" size={20} className={styles.serviceIcon} />
                <p className={styles.serviceText}>
                  <span>Free returns within {policies.returnDays} days, with doorstep pickup.</span>
                </p>
              </div>
              {whatsappHref ? (
                <div className={`${styles.serviceRow} ${styles.serviceLine}`}>
                  <Icon name="whatsapp" size={20} className={styles.serviceIcon} />
                  <a href={whatsappHref} className={styles.serviceLink}>
                    Chat with us on WhatsApp
                  </a>
                </div>
              ) : null}
            </section>

            <Accordion items={accordionItems(product, garment, settings)} className={styles.accordion} />
            <OpenOnDesktop ids={['fabric-care', 'size-fit']} />
          </div>
        </div>

        {rated && reviews ? (
          <div className={styles.rail}>
            <Reviews slug={product.slug} rating={product.rating!} count={product.reviewCount} reviews={reviews} />
          </div>
        ) : null}

        {look.length ? (
          <section
            aria-labelledby="complete-the-look"
            className={[styles.rail, styles.look, lookForm.className].filter(Boolean).join(' ')}
            style={lookForm.style}
          >
            <div className={lookForm.className ? `${styles.lookHead} ${railParts.head}` : styles.lookHead}>
              <h2 id="complete-the-look" className={styles.h2}>
                Complete the look
              </h2>
              <p className={styles.railNote}>Recommended to wear with {product.name.replace(/^The /, 'the ')}.</p>
            </div>
            <ProductGrid
              columns={{ phone: 2, tablet: 3, desktop: 3 }}
              label="Complete the look"
              className={lookForm.className ? `${styles.railGrid} ${railParts.cards}` : styles.railGrid}
            >
              {look.map((card, index) => (
                <RailCard key={card.id} card={card} stock={railStock} sizes={railSizes(lookPlan, index, LOOK_SIZES)} />
              ))}
            </ProductGrid>
          </section>
        ) : null}

        {alsoLike.items.length ? (
          <section aria-labelledby="you-may-also-like" className={[styles.rail, alsoForm.className].filter(Boolean).join(' ')} style={alsoForm.style}>
            <div className={alsoForm.className ? `${styles.railHead} ${railParts.head}` : styles.railHead}>
              <h2 id="you-may-also-like" className={styles.h2}>
                You may also like
              </h2>
              {alsoLike.category ? (
                <Link href={alsoLike.category.href} className={styles.railLink}>
                  {alsoLike.category.label}
                </Link>
              ) : null}
            </div>
            {alsoPlan.desktop === 'single' && lone && loneSecond ? (
              <Link href={`/products/${lone.slug}`} className={railParts.feature} tabIndex={-1} aria-hidden="true">
                <Image
                  src={loneSecond.src}
                  width={loneSecond.width}
                  height={loneSecond.height}
                  alt=""
                  sizes={alsoPlan.featureSizes ?? undefined}
                  className={railParts.featureImage}
                />
              </Link>
            ) : null}
            <ProductGrid
              columns={{ phone: 2, tablet: 2, desktop: 4 }}
              label="You may also like"
              className={alsoForm.className ? `${styles.railGrid} ${railParts.cards}` : styles.railGrid}
            >
              {alsoLike.items.map((card, index) => (
                <RailCard key={card.id} card={card} stock={railStock} sizes={railSizes(alsoPlan, index, ALSO_LIKE_SIZES)} />
              ))}
            </ProductGrid>
          </section>
        ) : null}
      </div>
    </ProductChoiceProvider>
  )
}

/*
 * Image widths for the rails. "Complete the look" has three columns on a tablet and, on a desktop,
 * three of the four columns beside its heading, so each card is a quarter of the row.
 */
const LOOK_SIZES = cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })
const ALSO_LIKE_SIZES = cardImageSizes({ phone: 2, tablet: 2, desktop: 4 })

/** A rail card's photograph `sizes`: as built, or for the columns its short form gives it (SIDES.md §7.1). */
function railSizes(plan: RailPlan, index: number, built: string): string {
  if (plan.phone === 'built' && plan.tablet === 'built' && plan.desktop === 'built') return built
  return index === 0 ? plan.firstSizes : plan.sizes
}

function RailCard({ card, stock, sizes }: { card: ProductCardData; stock: Awaited<ReturnType<typeof getCardStock>>; sizes: string }) {
  return <ProductCard product={card} stockLine={stockLine(stock[card.id] ?? [])} sizes={sizes} />
}

/**
 * Request-time: live stock and the viewer's wishlist, with the Product structured data. If they
 * cannot be read (the database out of reach for a moment), the buy box stays as it was drawn
 * before them: every size offered, with the bag checking stock when something is added.
 */
async function LiveBuyBox({ product, box, help, settings, reviews }: { product: ProductData; box: BuyBoxProduct; help: SizeHelp; settings: SiteSettings; reviews: ReviewView[] }) {
  const live = await Promise.all([getStock(product.id), getWishlistProductIds()]).catch((error: unknown) => {
    unstable_rethrow(error)
    console.error('[product] could not read live stock', error)
    return null
  })
  if (!live) return <BuyBox product={box} stock={null} help={help} />
  const [stock, saved] = live
  return (
    <>
      <JsonLd data={productJsonLd(product, settings, { stock, reviews })} />
      <BuyBox product={box} stock={stock} inWishlist={saved.includes(product.id)} help={help} />
    </>
  )
}

/** Request-time: the delivery check starts from a signed-in customer's saved PIN code (or none, if it cannot be read). */
async function SavedPinCheck({ delivery }: { delivery: PinCheckDelivery }) {
  const pin = await getSavedPin().catch((error: unknown) => {
    unstable_rethrow(error)
    return null
  })
  return <PinCheck initialPin={pin} delivery={delivery} />
}

/** Description, Fabric & care, Size & fit, Delivery & returns and Product details (Product board). */
function accordionItems(product: ProductData, garment: string, settings: SiteSettings): AccordionItem[] {
  const { contact } = settings
  const go = contact.grievanceOfficer
  const d = product.details
  const model = d.model
  const measurements = d.measurements ?? []
  const measuredSize = model?.size ?? product.sizes[Math.floor((product.sizes.length - 1) / 2)]
  const measured = measuredSize ? measurements.filter((m) => m.bySize[measuredSize] != null) : []
  const care = careSummary(d.care)
  const items: AccordionItem[] = [
    {
      id: 'description',
      title: 'Description',
      defaultOpen: true,
      content: (
        <>
          {d.description.map((paragraph) => (
            <p key={paragraph}>
              <Typeset text={paragraph} />
            </p>
          ))}
          {d.features?.length ? (
            <ul className={styles.features}>
              {d.features.map((feature) => (
                <li key={feature}>
                  <Typeset text={feature} />
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ),
    },
    {
      id: 'fabric-care',
      title: 'Fabric & care',
      content: (
        <div className={styles.fabric}>
          <div className={styles.satin} aria-hidden="true">
            <Wordmark brand={brandOf(settings)} className={styles.satinMark} />
            <span>
              {careLabelLines(d).map((line, index) => (
                <span key={line} className={styles.satinLine}>
                  {index > 0 ? <br /> : null}
                  {line}
                </span>
              ))}
            </span>
            <span>{madeInLabel(d.countryOfOrigin)}</span>
          </div>
          <div className={styles.fabricText}>
            <dl className={styles.facts}>
              {/* "Outer" only beside a lining; without one the row is simply the fabric. */}
              <dt>{d.lining ? 'Outer' : 'Fabric'}</dt>
              <dd>{d.outer ?? d.composition}</dd>
              {d.lining ? (
                <>
                  <dt>Lining</dt>
                  <dd>{d.lining}</dd>
                </>
              ) : null}
              {care ? (
                <>
                  <dt>Care</dt>
                  <dd>
                    <Typeset text={care} />
                  </dd>
                </>
              ) : null}
            </dl>
            <ul aria-label="Care symbols" className={styles.care}>
              {d.care.map((instruction) => (
                <li key={instruction.symbol}>
                  <CareSymbol symbol={instruction.symbol} label={instruction.label} />
                </li>
              ))}
            </ul>
            {d.careNote ? (
              <p className={styles.muted}>
                <Typeset text={d.careNote} />
              </p>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      id: 'size-fit',
      title: 'Size & fit',
      content: (
        <>
          {model ? <p>{[modelNote(model), model.note].filter(Boolean).join(' ')}</p> : null}
          {d.fit ? <p>{d.fit}</p> : null}
          {measured.length && measuredSize ? (
            <dl className={styles.measures}>
              {measured.map((m) => (
                <div key={m.point} className={styles.measure}>
                  <dt>
                    {m.label}, size {measuredSize}
                  </dt>
                  <dd>
                    <Measure value={m.bySize[measuredSize]} /> cm
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {product.sizeSystem !== 'one-size' ? <SizeGuideLink /> : null}
        </>
      ),
    },
    {
      id: 'delivery-returns',
      title: 'Delivery & returns',
      content: (
        <>
          {deliveryParagraphs(product.price, garment, settings).map((paragraph) => (
            <p key={paragraph}>
              <Typeset text={paragraph} />
            </p>
          ))}
          <p>
            Read more about <Link href="/help/delivery">delivery</Link> and <Link href="/help/returns">returns</Link>.
          </p>
        </>
      ),
    },
    {
      id: 'product-details',
      title: 'Product details',
      content: (
        <dl className={styles.details}>
          <div>
            <dt>Product</dt>
            <dd>{genericName(product.side, garment)}</dd>
          </div>
          <div>
            <dt>Country of origin</dt>
            <dd>{d.countryOfOrigin}</dd>
          </div>
          <div>
            {/* Legal Metrology: goods made in India name their manufacturer, imported goods their importer. */}
            <dt>{d.importMonth && !d.manufactureMonth ? 'Imported and marketed by' : 'Manufactured and marketed by'}</dt>
            <dd>
              {contact.legalName}, {contact.registeredOffice}
            </dd>
          </div>
          <div>
            <dt>MRP</dt>
            <dd>
              <span className="price">{formatINR(product.mrp)}</span> inclusive of all taxes
            </dd>
          </div>
          <div>
            <dt>Net quantity</dt>
            <dd>{netQuantity()}</dd>
          </div>
          <div>
            <dt>Sizes</dt>
            <dd>{sizesDeclaration(product.sizeSystem, product.sizes)}</dd>
          </div>
          {d.manufactureMonth ? (
            <div>
              <dt>Month and year of manufacture</dt>
              <dd>{d.manufactureMonth}</dd>
            </div>
          ) : d.importMonth ? (
            <div>
              <dt>Month and year of import</dt>
              <dd>{d.importMonth}</dd>
            </div>
          ) : null}
          <div>
            <dt>Style number</dt>
            <dd>{d.styleCode}</dd>
          </div>
          <div>
            <dt>Customer care</dt>
            <dd>
              <a href={derivedSettings(settings).phoneHref}>{contact.clientServices.phone}</a>,{' '}
              <a href={`mailto:${contact.clientServices.email}`}>{contact.clientServices.email}</a>, {contact.clientServices.hours}
            </dd>
          </div>
          <div>
            <dt>Grievance Officer</dt>
            <dd>
              {go.name}, <a href={`mailto:${go.email}`}>{go.email}</a>,{' '}
              {go.phone}
            </dd>
          </div>
        </dl>
      ),
    },
  ]
  return items
}
