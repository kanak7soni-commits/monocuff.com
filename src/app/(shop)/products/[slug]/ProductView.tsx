import Image from 'next/image'
import Link from 'next/link'
import { unstable_rethrow } from 'next/navigation'
import { connection } from 'next/server'
import { Fragment, Suspense } from 'react'
import { ILLUSTRATION_NOTE, isIllustration } from '@/lib/images'
import { fabricLines } from '@/lib/composition'
import { shownCodeLine, type ToldDiscount } from '@/lib/discounts'
import { formatINR } from '@/lib/money'
import { itemReturns, itemReturnsSentence, returnsSentence, returnTerms } from '@/lib/return-terms'
import { cardImageSizes, lowStockOf, pinCheckDelivery, stockLine, type LowStock, type PinCheckDelivery } from '@/lib/product-display'
import {
  careLabelLines,
  careSummary,
  deliveryParagraphs,
  genericName,
  makerRows,
  madeInLabel,
  netQuantity,
  productCrumbs,
  sizesDeclaration,
} from '@/lib/product-page'
import { withIllustrationNotes } from '@/lib/product-photos'
import { modelNote, type BodyCharts } from '@/lib/size-chart'
import { ONE_SIZE } from '@/lib/sizes'
import { brandOf, derivedSettings, type SiteSettings } from '@/lib/site/settings'
import type { ShopScope } from '@/lib/sides'
import { breadcrumbJsonLd, productJsonLd } from '@/lib/structured-data'
import { getProduct, getStock, type ProductCardData, type ProductData } from '@/server/catalog'
import { getProductCodes, getProductOffers } from '@/server/discounts'
import { getCardStock } from '@/server/editorial'
import type { AlsoLike } from '@/server/related'
import { getProductReviews, type ReviewView } from '@/server/reviews'
import { getViewer } from '@/server/session'
import { getSavedPin } from '@/server/shopper'
import { getWishlist } from '@/server/wishlist'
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
import { Skeleton } from '@/ui/Skeleton'
import { Wordmark } from '@/ui/Wordmark'
import { WovenLabel } from '@/ui/WovenLabel'
import { OpenOnDesktop, ProductPhotos, type ProductPhoto } from './ProductPhotos'
import styles from './product.module.css'

export interface ProductViewProps {
  product: ProductData
  /** The two rails, as src/server/related.ts reads them. */
  look: ProductCardData[]
  alsoLike: AlsoLike
  settings: SiteSettings
  charts: BodyCharts
  scope: ShopScope
  /** The office's preview: buying, the wishlist and Notify me are switched off, and nothing is said to search engines. */
  preview?: boolean
}

/** A product page's contents: the shop's (./page.tsx), and the office's preview of any product. */
export async function ProductView({ product, look, alsoLike, settings, charts, scope, preview = false }: ProductViewProps) {
  // The store's promises and contact details now (Settings in the office), cached in the static shell;
  // the size charts as edited in Catalogue, Size guide (the drawer, the size finder and the size line follow them).
  const { policies } = settings
  const { whatsappHref, phoneHref } = derivedSettings(settings)
  const help: SizeHelp = { whatsappHref, phone: settings.contact.clientServices.phone, phoneHref, charts }
  const delivery = pinCheckDelivery(settings)

  const rated = product.rating !== null && product.reviewCount > 0
  const [offers, reviews] = await Promise.all([
    getProductOffers(product.id),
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
  const garment = product.itemName
  // The drawing shows the cut, not a colour, so it stays in the gallery whichever colour is chosen.
  // A generated flat-lay says it is an illustration under each colour's first frame (STITCHFORD.md §2.7).
  const photos: ProductPhoto[] = withIllustrationNotes(
    product.images.map((image) => ({ ...image, colourId: image.role === 'flat' ? null : image.colourId })),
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
    imageOf: Object.fromEntries(photos.flatMap((photo) => (photo.role === 'main' && photo.colourId !== null ? [[photo.colourId, photo.src]] : []))),
  }
  const sideCrumbs = crumbs.slice(0, -1)

  return (
    <ProductChoiceProvider colours={product.colours} inAddress>
      <div className={`page-width ${styles.page}`}>
        {preview ? null : <JsonLd data={breadcrumbJsonLd(crumbs)} />}
        <Breadcrumbs items={crumbs} className={styles.crumbs} />

        <div className={styles.layout}>
          <ProductPhotos
            productName={product.name}
            photos={photos}
            colourOrder={product.colours.map((c) => c.id)}
            modelNote={modelNote(model)}
            measurements={measurements}
            measuredSize={measuredSizeOf(product)}
            className={styles.gallery}
          />

          <div className={styles.buy}>
            <div className={styles.head}>
              <div className={styles.headRow}>
                <nav aria-label="Breadcrumb" className={styles.phoneCrumbs}>
                  {sideCrumbs.map((crumb, index) => (
                    <span key={crumb.label}>
                      {index > 0 ? <span aria-hidden="true"> / </span> : null}
                      <Link href={crumb.href ?? '/'}>
                        <Typeset text={crumb.label} />
                      </Link>
                    </span>
                  ))}
                </nav>
                <WovenLabel className={styles.woven}>{madeInLabel(product.details.countryOfOrigin)}</WovenLabel>
              </div>
              <h1 className={styles.name}>
                <Typeset text={product.name} />{' '}
                <span className={styles.fabricLine}>
                  <Typeset text={product.fabricLine} />
                </span>
              </h1>
              <p className={styles.priceBlock}>
                {product.price > 0 ? (
                  <>
                    <Price amount={product.price} was={product.priorPrice} size="lg" className={styles.price} />
                    <span className={styles.small}>{product.details.piecesInPack ? `Pack of ${product.details.piecesInPack}, inclusive of all taxes` : 'Inclusive of all taxes'}</span>
                  </>
                ) : (
                  <span className={styles.small}>The price has not been set.</span>
                )}
              </p>
              {rated ? <RatingLink rating={product.rating!} count={product.reviewCount} className={styles.rating} /> : null}
              {offers.offers.length ? <Told discounts={offers.offers} how={offers.offers.length === 1 ? 'Applied automatically in your bag.' : 'The offer that saves you the most is applied automatically in your bag.'} /> : null}
              {offers.codeLines ? (
                <Suspense fallback={<Skeleton lines={offers.codeLines + 1} />}>
                  <ShownCodes productId={product.id} />
                </Suspense>
              ) : null}
            </div>

            <Suspense fallback={<BuyBox product={box} stock={null} help={help} preview={preview} />}>
              <LiveBuyBox product={product} box={box} help={help} settings={settings} reviews={reviews?.reviews ?? []} preview={preview} />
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
                  <span>
                    <Typeset text={itemReturnsSentence(itemReturns({ details: product.details, onSale: product.priorPrice !== null }, policies)) ?? returnsSentence(returnTerms(policies))} />
                  </span>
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

            <Accordion items={accordionItems(product, garment, settings, charts)} className={styles.accordion} />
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
              <p className={styles.railNote}>
                Recommended to wear with <Typeset text={product.name.replace(/^The /, 'the ')} />.
              </p>
            </div>
            <ProductGrid
              columns={{ phone: 2, tablet: 3, desktop: 3 }}
              label="Complete the look"
              className={lookForm.className ? `${styles.railGrid} ${railParts.cards}` : styles.railGrid}
            >
              {look.map((card, index) => (
                <RailCard key={card.id} card={card} stock={railStock} low={lowStockOf(policies)} sizes={railSizes(lookPlan, index, LOOK_SIZES)} />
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
                  <Typeset text={alsoLike.category.label} />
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
                <RailCard key={card.id} card={card} stock={railStock} low={lowStockOf(policies)} sizes={railSizes(alsoPlan, index, ALSO_LIKE_SIZES)} />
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

function RailCard({ card, stock, low, sizes }: { card: ProductCardData; stock: Awaited<ReturnType<typeof getCardStock>>; low: LowStock; sizes: string }) {
  return <ProductCard product={card} stockLine={stockLine(stock[card.id] ?? [], low)} sizes={sizes} />
}

/**
 * Request-time: live stock and the viewer's wishlist, with the Product structured data. If they
 * cannot be read (the database out of reach for a moment), the buy box stays as it was drawn
 * before them: every size offered, with the bag checking stock when something is added.
 */
async function LiveBuyBox({ product, box, help, settings, reviews, preview }: { product: ProductData; box: BuyBoxProduct; help: SizeHelp; settings: SiteSettings; reviews: ReviewView[]; preview: boolean }) {
  const live = await Promise.all([getStock(product.id), getWishlist()]).catch((error: unknown) => {
    unstable_rethrow(error)
    console.error('[product] could not read live stock', error)
    return null
  })
  if (!live) return <BuyBox product={box} stock={null} help={help} preview={preview} />
  const [stock, wishlist] = live
  const savedColourIds = wishlist.filter((entry) => entry.productId === product.id).map((entry) => entry.colourId)
  return (
    <>
      {preview ? null : <JsonLd data={productJsonLd(product, settings, { stock, reviews })} />}
      <BuyBox preview={preview} product={box} stock={stock} savedColourIds={savedColourIds} help={help} />
    </>
  )
}

/** Discounts that cover the product, in the thread's colour, each with its conditions under it, and how a customer gets them. */
function Told({ discounts, how }: { discounts: ToldDiscount[]; how: string }) {
  return (
    <div className={styles.offers}>
      {discounts.map(({ label, conditions }) => (
        <Fragment key={label}>
          <p className={styles.offer}>
            <Typeset text={label} />
          </p>
          {conditions ? <p className={styles.small}>{conditions}</p> : null}
        </Fragment>
      ))}
      <p className={styles.small}>{how}</p>
    </div>
  )
}

/**
 * Request-time: the codes shown in the shop that cover the product and that this customer can use now,
 * so that none stays in the page once it stops working. None while they cannot be read.
 */
async function ShownCodes({ productId }: { productId: number }) {
  await connection()
  const codes = await getViewer()
    .then((viewer) => getProductCodes(productId, { userId: viewer?.userId ?? null, sessionId: viewer?.sessionId ?? null, mobile: null }))
    .catch((error: unknown) => {
      unstable_rethrow(error)
      console.error('[product] could not read the codes', error)
      return []
    })
  return codes.length ? <Told discounts={codes.map((code) => ({ ...code, label: shownCodeLine(code) }))} how={codes.length === 1 ? 'Apply the code in your bag.' : 'Apply one of these codes in your bag.'} /> : null
}

/** Request-time: the delivery check starts from a signed-in customer's saved PIN code (or none, if it cannot be read). */
async function SavedPinCheck({ delivery }: { delivery: PinCheckDelivery }) {
  const savedPin = await getSavedPin().catch((error: unknown) => {
    unstable_rethrow(error)
    return null
  })
  return <PinCheck savedPin={savedPin} delivery={delivery} />
}

/** The size whose measurements are shown until one is chosen: the one the model wears while it is offered, otherwise the middle one. */
function measuredSizeOf(product: ProductData): string | null {
  const worn = product.details.model?.size
  return worn && product.sizes.includes(worn) ? worn : (product.sizes[Math.floor((product.sizes.length - 1) / 2)] ?? null)
}

/** Description, Fabric & care, Size & fit, Delivery & returns and Product details (Product board). */
function accordionItems(product: ProductData, garment: string, settings: SiteSettings, charts: BodyCharts): AccordionItem[] {
  const { contact } = settings
  const go = contact.grievanceOfficer
  const d = product.details
  const model = d.model
  const measurements = d.measurements ?? []
  const measuredSize = measuredSizeOf(product)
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
                  {/* A percentage stays with its fibre: "55% linen," above "45% cotton". */}
                  <Typeset text={line.replaceAll('% ', '%\u00a0')} />
                </span>
              ))}
            </span>
            <span>{madeInLabel(d.countryOfOrigin)}</span>
          </div>
          <div className={styles.fabricText}>
            <dl className={styles.facts}>
              {/* "Outer" only beside a lining; without one the row is simply the fabric. */}
              <dt>{d.lining ? 'Outer' : 'Fabric'}</dt>
              <dd className={styles.fabricLines}>
                {fabricLines(d).map((line) => (
                  <p key={line}>
                    <Typeset text={line.replaceAll('% ', '%\u00a0')} />
                  </p>
                ))}
              </dd>
              {d.lining ? (
                <>
                  <dt>Lining</dt>
                  <dd>
                    <Typeset text={d.lining} />
                  </dd>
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
          {model ? (
            <p>
              <Typeset text={[modelNote(model), model.note].filter(Boolean).join(' ')} />
            </p>
          ) : null}
          {d.fit ? (
            <p>
              <Typeset text={d.fit} />
            </p>
          ) : null}
          {measured.length && measuredSize ? (
            <dl className={styles.measures}>
              {measured.map((m) => (
                <div key={m.point} className={styles.measure}>
                  <dt>
                    <Typeset text={m.label} />
                    {measuredSize === ONE_SIZE ? '' : `, size ${measuredSize}`}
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
          {deliveryParagraphs(product.price, garment, settings, itemReturns({ details: d, onSale: product.priorPrice !== null }, settings.policies)).map((paragraph) => (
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
            <dd>
              <Typeset text={d.countryOfOrigin} />
            </dd>
          </div>
          {makerRows(d, contact).map((row) => (
            <div key={row.term}>
              <dt>{row.term}</dt>
              <dd>
                <Typeset text={row.text} />
              </dd>
            </div>
          ))}
          <div>
            <dt>MRP</dt>
            <dd>
              <span className="price">{formatINR(product.mrp)}</span> inclusive of all taxes
            </dd>
          </div>
          <div>
            <dt>Net quantity</dt>
            <dd>{netQuantity(d.piecesInPack)}</dd>
          </div>
          {d.piecesInPack ? (
            <div>
              <dt>Price of each piece</dt>
              <dd>
                <span className="price">{formatINR(Math.round(product.price / d.piecesInPack))}</span>
              </dd>
            </div>
          ) : null}
          <div>
            <dt>Sizes</dt>
            <dd>{sizesDeclaration(product.sizeSystem, product.sizes, charts)}</dd>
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
          {d.facts?.map((fact, index) => (
            <div key={index}>
              <dt>
                <Typeset text={fact.label} />
              </dt>
              <dd>
                <Typeset text={fact.text} />
              </dd>
            </div>
          ))}
          <div>
            <dt>Customer care</dt>
            <dd>
              <a href={derivedSettings(settings).phoneHref}><Typeset text={contact.clientServices.phone} /></a>,{' '}
              <a href={`mailto:${contact.clientServices.email}`}>{contact.clientServices.email}</a>, <Typeset text={derivedSettings(settings).hours} />
            </dd>
          </div>
          <div>
            <dt>Grievance Officer</dt>
            <dd>
              {go.name}, <a href={`mailto:${go.email}`}>{go.email}</a>,{' '}
              <Typeset text={go.phone} />
            </dd>
          </div>
        </dl>
      ),
    },
  ]
  // An item in one size, with no model, fit or measurements to describe, has nothing to say of its size.
  return model || d.fit || measured.length || product.sizeSystem !== 'one-size' ? items : items.filter((item) => item.id !== 'size-fit')
}
