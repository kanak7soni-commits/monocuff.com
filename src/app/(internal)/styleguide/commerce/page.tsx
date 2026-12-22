import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense, type ReactNode } from 'react'
import { pageMetadata } from '@/lib/metadata'
import { staticImage } from '@/lib/images'
import { cardImageSizes, pinCheckDelivery, STARTING_LOW_STOCK, stockLine } from '@/lib/product-display'
import { galleryForColour } from '@/lib/product-page'
import { startingSettings } from '@/lib/site/starting-settings'
import { modelNote } from '@/lib/size-chart'
import type { TrackingEvent } from '@/lib/tracking'
import { getProduct, getStock, listProducts, type ProductCardData, type ProductData } from '@/server/catalog'
import { getImageColours } from '@/server/related'
import { getSettings } from '@/server/site'
import { NotifyMe } from '@/ui/NotifyMe'
import { PinCheck } from '@/ui/PinCheck'
import { ProductCard } from '@/ui/ProductCard'
import { MeasurementsPanel, ProductGallery } from '@/ui/ProductGallery'
import { ProductGrid } from '@/ui/ProductGrid'
import { Selvedge } from '@/ui/Selvedge'
import { Skeleton } from '@/ui/Skeleton'
import { ToastRegion } from '@/ui/Toast'
import { TrackingTimeline } from '@/ui/TrackingTimeline'
import { WishlistButton } from '@/ui/WishlistButton'
import { commerceStyleguideAvailable } from './available'
import { BuyBoxDemo, ColourPickerState, SizeGuideDemo, SizePickerState, type DemoProduct } from './Demos'
import styles from './commerce.module.css'

/** The delivery check shows the starting content's express promise here (the shop reads the live settings). */
const DELIVERY = pinCheckDelivery(startingSettings)

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings()
  return pageMetadata({
    title: 'Commerce components',
    description: 'Product cards, the buy box, the size guide, the gallery and tracking, in each state.',
    path: '/styleguide/commerce',
    noIndex: true,
    siteName: settings.store.name,
  })
}

/** The shipment of order SF-0396 in the seeded data, as the account page shows it. */
const SHIPMENT: TrackingEvent[] = [
  { at: '2026-10-21T13:10:00Z', label: 'Order placed' },
  { at: '2026-10-22T10:00:00Z', label: 'Packed', location: 'Mumbai' },
  { at: '2026-10-23T11:35:00Z', label: 'Shipped with Delhivery', location: 'Mumbai' },
  { at: '2026-10-23T17:10:00Z', label: 'Left the sorting centre', location: 'Bhiwandi' },
  { at: '2026-10-26T02:42:00Z', label: 'Arrived at the Mumbai hub', location: 'Andheri East' },
]
/** 11 am IST on Monday 26 October 2026, the day the boards are set. */
const BOARD_DAY = new Date('2026-10-26T05:30:00Z')

/** The shirts the demos show, the Oxford Shirt first. */
const SLUGS = ['the-oxford-shirt', 'the-linen-shirt', 'the-cuban-collar-shirt', 'the-denim-shirt', 'the-poplin-shirt', 'the-chambray-shirt'] as const

/** Internal reference: every wave-two commerce component, with catalogue data, in each state. */
export default async function CommerceStyleguidePage() {
  if (!commerceStyleguideAvailable()) notFound()

  const [products, six, four, cards] = await Promise.all([
    Promise.all(SLUGS.map((slug) => getProduct(slug))),
    listProducts({ side: 'men', limit: 6 }),
    listProducts({ side: 'men', limit: 4 }),
    listProducts({ slugs: ['the-striped-oxford', 'the-oxford-shirt', 'the-pinstripe-shirt', 'the-chambray-shirt', 'the-linen-shirt', 'the-cuban-collar-shirt'] }),
  ])
  const [oxford, linen, cuban, denim, poplin, chambray] = products
  if (!oxford || !linen || !cuban || !denim || !poplin || !chambray) notFound()
  // Each photograph's colour, as the product page reads it, so a gallery opens on the first colour's.
  const [oxfordColours, linenColours] = await Promise.all([getImageColours(oxford.id), getImageColours(linen.id)])
  const card = (slug: string) => cards.find((c) => c.slug === slug)
  const striped = card('the-striped-oxford')
  const oxfordCard = card('the-oxford-shirt')
  const pinstripe = card('the-pinstripe-shirt')
  const chambrayCard = card('the-chambray-shirt')
  const linenCard = card('the-linen-shirt')
  const cubanCard = card('the-cuban-collar-shirt')
  // A sale state for the board's example, on a shirt the stand-in catalogue sells at full price.
  const onSale: ProductCardData | undefined = pinstripe && { ...pinstripe, price: 749_00, priorPrice: pinstripe.price, label: 'Sale' }
  const oxfordFlat = oxford.details.measurements ?? []

  return (
    <>
      <Selvedge />
      <main className={styles.page}>
        <header className={styles.intro}>
          <div>
            <h1 className={styles.title}>Commerce</h1>
            <p className={styles.subtitle}>Cards, choices and delivery, shown in each state</p>
          </div>
          <p className={styles.lede}>
            The parts of the product, collection, wishlist and account pages, built with the stand-in catalogue. Stock,
            the wishlist and the delivery check are live: a heart or Add to bag here changes this browser&rsquo;s wishlist
            and bag.
          </p>
        </header>

        <Section
          id="cards"
          title="Product cards"
          lede="One card: full from 768 px, compact on phones. A 2:3 photograph that changes to the second view on hover, at most one woven label, the heart top right, the name with its italic fabric line, then the price. A stock line appears only when stock is low."
        >
          <div className={styles.cards}>
            {striped ? (
              <Demo caption="Full card">
                <ProductCard product={striped} priority sizes={cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })} />
              </Demo>
            ) : null}
            {oxfordCard ? (
              <Demo caption="Full card, in the wishlist. The heart fills and the button is pressed.">
                <ProductCard product={oxfordCard} inWishlist sizes={cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })} />
              </Demo>
            ) : null}
            {chambrayCard ? (
              <Demo caption="Full card, low stock in the size filtered by">
                <Suspense fallback={<ProductCard product={chambrayCard} sizes={cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })} />}>
                  <LowStockCard product={chambrayCard} variants={chambray.variants} size="S" />
                </Suspense>
              </Demo>
            ) : null}
            {onSale ? (
              <Demo caption="Full card, Sale: the price in red, the earlier price struck through">
                <ProductCard product={onSale} sizes={cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })} />
              </Demo>
            ) : null}
          </div>
          {linenCard && cubanCard ? (
            <Demo caption="Compact cards, two to a row, as on a 390 px phone">
              <div className={styles.phoneFrame}>
                <Suspense fallback={<ProductCard product={linenCard} variant="compact" />}>
                  <LowStockCard product={linenCard} variants={linen.variants} variant="compact" />
                </Suspense>
                <ProductCard product={cubanCard} variant="compact" />
              </div>
            </Demo>
          ) : null}
        </Section>

        <Section
          id="grid"
          title="Product grid"
          lede="A list of cards: two columns on phones, three on tablets and three or four on desktops, with 24 px gutters and 40 px between rows (12 and 28 px on phones)."
        >
          <Demo caption="Shirts, three columns">
            <ProductGrid label="Shirts">
              {six.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </ProductGrid>
          </Demo>
          <Demo caption="Shirts, four columns, as in You may also like">
            <ProductGrid columns={{ desktop: 4 }} label="You may also like">
              {four.map((product) => (
                <ProductCard key={product.id} product={product} sizes={cardImageSizes({ phone: 2, tablet: 3, desktop: 4 })} />
              ))}
            </ProductGrid>
          </Demo>
        </Section>

        <Section
          id="product"
          title="Gallery and buy box"
          lede="As the product page composes them. Photographs in two columns with captions, the technical drawing beside the measurements, and each photograph enlarges. On phones one photograph at a time with thumbnails. The buy box checks the size before adding to the bag."
        >
          <div className={styles.productLayout}>
            <ProductGallery
              productName={oxford.name}
              images={firstColourGallery(oxford, oxfordColours)}
              modelNote={modelNote(oxford.details.model)}
              className={styles.productGallery}
              flatAside={
                oxfordFlat.length ? (
                  <MeasurementsPanel
                    size={oxford.details.model?.size ?? 'S'}
                    measurements={oxfordFlat}
                    action={<Link href="/help/size-guide">See all sizes in the size guide</Link>}
                  />
                ) : null
              }
            />
            <div className={styles.productBox}>
              <div className={styles.productName}>
                <h3 className={styles.productH}>
                  {oxford.name}
                  <span className={styles.productFabric}>{oxford.fabricLine}</span>
                </h3>
              </div>
              <Suspense fallback={<Skeleton height={420} />}>
                <LiveBuyBox product={oxford} />
              </Suspense>
            </div>
          </div>
          <Demo caption="With a landscape photograph, as on the Product board: it runs across both columns, and the drawing sits beside the measurements">
            <div className={styles.galleryOnly}>
              <ProductGallery
                productName={oxford.name}
                label="Photographs of the Oxford Shirt, as on the Product board"
                images={boardGallery(oxford, oxfordColours)}
                modelNote={modelNote(oxford.details.model)}
                flatAside={
                  oxfordFlat.length ? (
                    <MeasurementsPanel
                      size={oxford.details.model?.size ?? 'S'}
                      measurements={oxfordFlat}
                      action={<Link href="/help/size-guide">See all sizes in the size guide</Link>}
                    />
                  ) : null
                }
              />
            </div>
          </Demo>
          <Demo caption="Men's gallery: six photographs, no drawing">
            <div className={styles.galleryOnly}>
              <ProductGallery productName={linen.name} images={firstColourGallery(linen, linenColours)} modelNote={modelNote(linen.details.model)} />
            </div>
          </Demo>
        </Section>

        <Section
          id="sizes"
          title="Size picker"
          lede="Buttons, not a list. A low size has a corner in the thread’s colour and says how many are left; a sold-out size is dashed, struck through and offers Notify me. The line beneath converts the size, and Add to bag without a size says so by the legend and moves focus to the sizes."
        >
          <Suspense fallback={<Skeleton height={320} />}>
            <SizeStates oxford={oxford} linen={linen} cuban={cuban} denim={denim} />
          </Suspense>
        </Section>

        <Section
          id="colours"
          title="Colour picker"
          lede="Photographed cuts of the cloth with a pinked edge, each named. The colour shown has a double ink edge and a check; a sold-out colour is dashed, struck through and says so. A product in one colour shows its swatch without a control."
        >
          <div className={styles.grid3}>
            <Demo caption="Three colours, tinted from the fabric's own swatch">
              <ColourPickerState colours={oxford.colours} swatchImage={oxford.fabric?.swatchImage} />
            </Demo>
            <Demo caption="A colour sold out in every size">
              <ColourPickerState
                colours={poplin.colours.map((c, i) => ({ ...c, soldOut: i === 1 }))}
                swatchImage={poplin.fabric?.swatchImage}
              />
            </Demo>
            <Demo caption="One colour">
              <ColourPickerState colours={linen.colours} swatchImage={linen.fabric?.swatchImage} />
            </Demo>
          </div>
        </Section>

        <Section
          id="wishlist"
          title="Wishlist button"
          lede="A 44 px heart over the photograph, the full-width button of the buy box, and the square beside Add to bag on phones. Each changes at once, follows the server, and confirms with a toast that offers Undo."
        >
          <div className={styles.grid2}>
            <Demo caption="On a card: a 44 px poplin plate">
              <div className={styles.swatchGround}>
                <WishlistButton productId={poplin.id} productName={poplin.name} initiallySaved={false} image={{ src: poplin.images[0]?.src ?? '' }} />
              </div>
            </Demo>
            <Demo caption="On a compact card: a 32 px plate inside the 44 px target">
              <div className={styles.swatchGround}>
                <WishlistButton productId={denim.id} productName={denim.name} initiallySaved={false} size="sm" />
              </div>
            </Demo>
            <Demo caption="In the buy box">
              <WishlistButton productId={cuban.id} productName={cuban.name} initiallySaved={false} variant="button" />
            </Demo>
            <Demo caption="Beside Add to bag in the phone's sticky bar: a 52 px square">
              <div className={styles.stickyBar}>
                <WishlistButton productId={linen.id} productName={linen.name} initiallySaved={false} variant="square" />
              </div>
            </Demo>
          </div>
        </Section>

        <Section
          id="delivery"
          title="Delivery check and Notify me"
          lede="The PIN code gives a dated promise and says whether express is offered; it is remembered in this browser so checkout can fill it in. Notify me takes an email address or a mobile number, with no account."
        >
          <div className={styles.grid2}>
            <Demo caption="Delivery check. Try 400050, then 403001, then 12345.">
              <div className={styles.rows} id="pin-check">
                <PinCheck delivery={DELIVERY} />
              </div>
            </Demo>
            <Demo caption="A PIN code from a saved address, checked as the page opens">
              <div className={styles.rows} id="pin-known">
                <PinCheck initialPin="110017" delivery={DELIVERY} />
              </div>
            </Demo>
            <Demo caption="Notify me for a sold-out size, on its own">
              <NotifyMe variantId={variantFor(oxford, 'L')} size="L" />
            </Demo>
          </div>
        </Section>

        <Section
          id="guide"
          title="Size guide"
          lede="The chart for the product's sizes with UK, India and EU equivalents, body measurements and the garment laid flat, in centimetres or inches; how to measure beside the drawing on pattern paper; and where to ask."
        >
          <Suspense fallback={<SizeGuides oxford={oxford} linen={linen} cuban={cuban} denim={denim} />}>
            <LiveSizeGuides oxford={oxford} linen={linen} cuban={cuban} denim={denim} />
          </Suspense>
        </Section>

        <Section
          id="tracking"
          title="Tracking timeline"
          lede="Every scan from the carrier, oldest first: done in madras green with its date, the latest update in a heavier weight with its time, and the steps to come muted along a dotted line."
        >
          <div className={styles.grid2}>
            <Demo caption="On its way: order SF-0396, on Monday 26 October">
              <div className={styles.panel}>
                <TrackingTimeline events={SHIPMENT} now={BOARD_DAY} />
              </div>
            </Demo>
            <Demo caption="Delivered">
              <div className={styles.panel}>
                <TrackingTimeline
                  events={[
                    { at: '2026-10-03T11:40:00Z', label: 'Shipped with Delhivery', location: 'Mumbai' },
                    { at: '2026-10-06T07:52:00Z', label: 'Delivered', location: 'Bandra West, Mumbai' },
                  ]}
                  now={BOARD_DAY}
                />
              </div>
            </Demo>
          </div>
        </Section>
      </main>
      <ToastRegion />
    </>
  )
}

function variantFor(product: ProductData, size: string, colourIndex = 0): number {
  const colour = product.colours[colourIndex]?.id
  return product.variants.find((v) => v.colourId === colour && v.size === size)?.id ?? -1
}

function garmentFor(product: ProductData): string {
  return product.sizeSystem === 'shirt' ? 'Shirt' : 'Garment'
}

function demoProduct(product: ProductData, stock: Record<number, number>): DemoProduct {
  return {
    id: product.id,
    name: product.name,
    price: product.price,
    system: product.sizeSystem,
    sizes: product.sizes,
    colours: product.colours,
    variants: product.variants.map((v) => ({ id: v.id, colourId: v.colourId, size: v.size, stock: stock[v.id] ?? 0 })),
    swatchImage: product.fabric?.swatchImage ?? null,
    fitNote: product.details.fit ?? null,
    model: product.details.model ? { heightCm: product.details.model.heightCm, size: product.details.model.size } : null,
    measurements: product.details.measurements ?? null,
    garment: garmentFor(product),
    image: product.images[0]?.src ?? '',
  }
}

/** Request-time: live stock. */
async function LiveBuyBox({ product }: { product: ProductData }) {
  const stock = await getStock(product.id)
  return <BuyBoxDemo product={demoProduct(product, stock)} />
}

async function LowStockCard({
  product,
  variants,
  size,
  variant = 'full',
}: {
  product: ProductCardData
  variants: ProductData['variants']
  size?: string
  variant?: 'full' | 'compact'
}) {
  const stock = await getStock(product.id)
  const line = stockLine(
    variants.map((v) => ({ size: v.size, stock: stock[v.id] ?? 0 })),
    STARTING_LOW_STOCK,
    { size },
  )
  return (
    <ProductCard
      product={product}
      variant={variant}
      stockLine={line ?? (size ? null : lowestLine(variants, stock))}
      sizes={variant === 'full' ? cardImageSizes({ phone: 2, tablet: 3, desktop: 4 }) : undefined}
    />
  )
}

/** For the compact demo: the lowest size in stock, as the collection would show under a size filter. */
function lowestLine(variants: ProductData['variants'], stock: Record<number, number>): string | null {
  const low = variants
    .map((v) => ({ size: v.size, stock: stock[v.id] ?? 0 }))
    .filter((v) => v.stock > 0)
    .sort((a, b) => a.stock - b.stock)[0]
  return low ? stockLine([low], STARTING_LOW_STOCK, { size: low.size }) : null
}

async function SizeStates({ oxford, linen, cuban, denim }: { oxford: ProductData; linen: ProductData; cuban: ProductData; denim: ProductData }) {
  const [oxfordStock, linenStock, cubanStock, denimStock] = await Promise.all([
    getStock(oxford.id),
    getStock(linen.id),
    getStock(cuban.id),
    getStock(denim.id),
  ])
  const options = (product: ProductData, stock: Record<number, number>) => {
    const colour = product.colours[0]?.id
    return product.variants
      .filter((v) => v.colourId === colour)
      .map((v) => ({ size: v.size, variantId: v.id, stock: stock[v.id] ?? 0 }))
  }
  const oxfordSizes = options(oxford, oxfordStock)
  return (
    <div className={styles.grid2}>
      <Demo caption="Before a size is chosen">
        <SizePickerState sizes={oxfordSizes} system={oxford.sizeSystem} fitNote="Relaxed, boxy fit. We recommend your usual size, or one size down for a closer fit." />
      </Demo>
      <Demo caption="Add to bag was pressed before a size was chosen">
        <SizePickerState sizes={oxfordSizes} system={oxford.sizeSystem} error="Choose a size first." />
      </Demo>
      <Demo caption="A size is chosen">
        <SizePickerState sizes={oxfordSizes} system={oxford.sizeSystem} initial="S" fitNote="Relaxed, boxy fit. We recommend your usual size, or one size down for a closer fit." />
      </Demo>
      <Demo caption="A sold-out size is chosen: Notify me opens beneath">
        <SizePickerState sizes={oxfordSizes} system={oxford.sizeSystem} initial={oxfordSizes.find((s) => s.stock <= 0)?.size ?? null} />
      </Demo>
      <Demo caption="A linen shirt, with the Indian size in inches">
        <SizePickerState
          sizes={options(linen, linenStock)}
          system={linen.sizeSystem}
          initial="40"
          fitNote={modelNote(linen.details.model)}
        />
      </Demo>
      <Demo caption="A Cuban collar shirt and a denim shirt">
        <div className={styles.stack}>
          <SizePickerState sizes={options(cuban, cubanStock)} system={cuban.sizeSystem} initial="M" guide={false} />
          <SizePickerState sizes={options(denim, denimStock)} system={denim.sizeSystem} guide={false} />
        </div>
      </Demo>
    </div>
  )
}

type GuideProducts = { oxford: ProductData; linen: ProductData; cuban: ProductData; denim: ProductData }

/** The size guides; with live stock the size finder passes over sold-out sizes. */
function SizeGuides({ oxford, linen, cuban, denim, stock = {} }: GuideProducts & { stock?: Record<number, Record<number, number>> }) {
  const bySize = (product: ProductData) => {
    const live = stock[product.id]
    if (!live) return null
    const colour = product.colours[0]?.id
    return Object.fromEntries(product.variants.filter((v) => v.colourId === colour).map((v) => [v.size, live[v.id] ?? 0]))
  }
  return (
    <div className={styles.buttons}>
      <SizeGuideDemo product={demoProduct(oxford, {})} label="Oxford shirt, size S marked" selected="S" stock={bySize(oxford)} />
      <SizeGuideDemo product={demoProduct(oxford, {})} label="Oxford shirt, before a size is chosen" stock={bySize(oxford)} />
      <SizeGuideDemo product={demoProduct(linen, {})} label="Linen shirt" stock={bySize(linen)} />
      <SizeGuideDemo product={demoProduct(cuban, {})} label="Cuban collar shirt" stock={bySize(cuban)} />
      <SizeGuideDemo product={demoProduct(denim, {})} label="Denim shirt" stock={bySize(denim)} />
    </div>
  )
}

/** Request-time: the size guides with live stock. */
async function LiveSizeGuides(products: GuideProducts) {
  const ids = [products.oxford.id, products.linen.id, products.cuban.id, products.denim.id]
  const stock = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await getStock(id)] as const)))
  return <SizeGuides {...products} stock={stock} />
}

/**
 * A product's gallery as its page opens: the first colour's photographs and the drawing
 * (photographs belong to their colour, design/STITCHFORD.md §4.5).
 */
function firstColourGallery(product: ProductData, colours: Record<string, number | null>): ProductData['images'] {
  const photos = product.images.map((image) => ({ ...image, colourId: image.role === 'flat' ? null : (colours[image.src] ?? null) }))
  return galleryForColour(photos, product.colours[0]?.id ?? 0, product.colours.map((colour) => colour.id)).images
}

/**
 * A landscape editorial photograph, for the gallery's full-width cell (the shirts are photographed
 * upright): the close-up of shirt fabric that opens the journal's fabric guide, credited on /credits
 * (STITCHFORD.md §4.5).
 */
const LANDSCAPE = '/images/editorial/shirting-button-and-buttonhole.jpg'

/**
 * A product's gallery as the Product board lays it out: the photographs in cells, then a landscape
 * photograph across both columns, then the drawing. The landscape is an editorial stand-in, since
 * every generated shirt image is upright.
 */
function boardGallery(product: ProductData, colours: Record<string, number | null>): ProductData['images'] {
  const images = firstColourGallery(product, colours)
  const byRole = (role: string) => images.filter((image) => image.role === role)
  if (images.some((image) => image.src === LANDSCAPE)) return images
  return [
    ...byRole('main'),
    ...byRole('alternate'),
    ...byRole('gallery'),
    ...byRole('detail'),
    {
      ...staticImage(LANDSCAPE),
      alt: 'Grey striped shirting with a pale blue placket, close up, with a four-hole button and a buttonhole',
      caption: 'An editorial photograph across both columns.',
      role: 'gallery',
    },
    ...byRole('flat'),
  ]
}

function Section({ id, title, lede, children }: { id: string; title: string; lede: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={styles.section}>
      <div>
        <h2 id={`${id}-h`} className={styles.secH}>
          {title}
        </h2>
        <p className={styles.secP}>{lede}</p>
      </div>
      {children}
    </section>
  )
}

function Demo({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className={styles.demo}>
      <span className={styles.cap}>{caption}</span>
      {children}
    </div>
  )
}
