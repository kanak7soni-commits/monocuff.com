import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { clearSaleDatesAction } from '@/app/actions/admin/bulk'
import { setStatusAction } from '@/app/actions/admin/products'
import { discountDates } from '@/lib/admin-discounts'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { PRODUCT_RETURNS, productReturns, sizesFor, toPackLine, variantTitle } from '@/lib/admin-products'
import { asSizeSystem } from '@/lib/sizes'
import { clothingRatesOn, clothingRatesPhrase, gstRatePercent } from '@/lib/gst'
import { formatINR } from '@/lib/money'
import { can } from '@/server/admin/permissions'
import { getOfficeProduct, productFormOptions, productHistory, type OfficeProduct, type OfficeVariant } from '@/server/admin/products'
import { whereProductShown, type Place } from '@/server/admin/site/usage'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { getSettings } from '@/server/site'
import type { RecordedPrice } from '@/server/price-history'
import { Count } from '@/ui/Count'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { LinkedFrom } from '@/ui/admin/LinkedFrom'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Notice } from '@/ui/Notice'
import { Chip, StatusChip, stockStatus } from '@/ui/admin/StatusChip'
import { StockAdjust } from '@/ui/admin/StockAdjust'
import { Timeline } from '@/ui/admin/Timeline'
import { Button } from '@/ui/Button'
import { Price } from '@/ui/Price'
import { inSentence } from '@/ui/ShopTheLook/words'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { productHistoryDetail } from '@/lib/product-history'
import { saleSeen } from '@/lib/sale'
import { priceInShop, priceState } from '../price-words'
import { ChangeAddress } from '../../_shell/ChangeAddress'
import { DeleteProduct, DuplicateProduct } from './CopyAndDelete'
import { Photographs } from './Photographs'
import { ColourForm, ColourList, PriceForm, ShowOrHide, SizeForm, SizeList, SkuForm } from './ProductParts'
import styles from './product.module.css'
import { notOnShopLine, productBanner, publishWhileOffLine } from '@/lib/admin-sides'
import type { Side } from '@/lib/sides'
import { officeLowStock } from '@/server/admin/stock'
import { getShopStatus } from '@/server/shop-status'
import { getShopScope } from '@/server/site/sides'

type Params = Promise<{ slug: string }>

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return titleOf('product', (await params).slug, 'Product')
}

/**
 * /admin/products/<slug> (ADMIN.md, screen 5): one product. Its status (publish, unpublish,
 * archive), its price and sale price, its sizes with stock and SKUs, its colours
 * and sizes, its photographs, a summary of its details (edited on their own page), the record of
 * the prices it was offered at (which its "was" price is worked out from) and its history.
 * Assistants see it all and can adjust stock; changing the product is for owners and managers.
 */
export default function ProductOfficePage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <Skeleton width="35%" height={36} />
          <Skeleton lines={10} />
        </>
      }
    >
      <ProductOffice params={params} />
    </Suspense>
  )
}

async function ProductOffice({ params }: { params: Params }) {
  const { slug: raw } = await params
  const slug = decodeURIComponent(raw)
  const staff = await requireStaff('products.view', `/admin/products/${raw}`)
  const product = await getOfficeProduct(slug)
  if (!product) notFound()
  const [history, options, scope, places, low, shop] = await Promise.all([
    productHistory(product.id),
    productFormOptions(),
    getShopScope(),
    product.status === 'active' ? whereProductShown(product.slug) : [],
    officeLowStock(),
    getShopStatus(),
  ])
  const shopOpen = shop.mode === 'open'
  // Its side off (spec/SIDES.md §20.7): kept and editable, not on sale until the side is on again.
  const closed = scope.closed && product.side === scope.closed ? scope.closed : null
  const may = {
    create: can(staff.role, 'products.create'),
    edit: can(staff.role, 'products.edit'),
    price: can(staff.role, 'products.price'),
    publish: can(staff.role, 'products.publish'),
    adjust: can(staff.role, 'stock.adjust'),
  }
  const category = product.category.name
  const styleCode = product.details.styleCode
  const now = new Date()

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: product.name }]}
        title={product.name}
        status={<StatusChip kind="product" status={product.status} />}
        description={
          <>
            {[category, product.fabricLine].filter(Boolean).join(', ')}. Style code {styleCode}.
          </>
        }
        actions={
          <>
            {product.status === 'active' && closed ? (
              <span className={styles.headerNote}>{notOnShopLine(closed)}</span>
            ) : product.status === 'active' && product.category.hidden ? (
              <span className={styles.headerNote}>Its category is hidden from the shop.</span>
            ) : product.status === 'active' ? (
              <a href={`/products/${product.slug}`} target="_blank" rel="noopener" className={styles.headerLink}>
                View product page<span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            ) : null}
            {product.status !== 'active' || closed || product.category.hidden ? (
              <a href={`/admin/preview/products/${product.slug}`} target="_blank" rel="noopener" className={styles.headerLink}>
                Preview<span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            ) : null}
            {may.edit ? (
              <Button href={`/admin/products/${product.slug}/details`} variant="secondary">
                Edit details
              </Button>
            ) : null}
            {may.create ? <DuplicateProduct slug={product.slug} name={product.name} photographs={product.images.length} /> : null}
          </>
        }
      />

      {closed ? (
        <Notice tone="info" className={styles.sideOff}>
          {productBanner(closed)}
        </Notice>
      ) : null}

      <div className={styles.layout}>
        <div className={styles.aside}>
          <AdminSection title="Status">
            <StatusPanel product={product} mayEdit={may.edit} mayPublish={may.publish} mayDelete={may.create && !product.everPublished} closed={closed} places={places} shopOpen={shopOpen} />
          </AdminSection>
          <AdminSection id="price" title="Price" description={may.price ? undefined : 'Only managers and owners can change prices.'}>
            <div className={styles.stack}>
              {may.price ? (
                <PriceForm
                  slug={product.slug}
                  name={product.name}
                  price={product.price}
                  salePrice={product.salePrice}
                  until={(product.nextSale?.startsAt ?? product.saleEndsAt)?.toISOString() ?? ''}
                  priorPrice={product.priorPrice}
                  lowest={product.lowestRecentPrice}
                  state={priceState({ status: product.status, categoryHidden: product.category.hidden })}
                />
              ) : (
                <KeyValue
                  items={[
                    { label: 'Price', value: product.price ? <Price amount={product.price} size="sm" /> : null },
                    { label: 'Sale price', value: product.salePrice != null ? <Price amount={product.salePrice} was={product.priorPrice} size="sm" /> : null },
                  ]}
                />
              )}
              <SaleDates product={product} now={now} mayPrice={may.price} />
              <p className={styles.preview}>
                The “was” price is the lowest price of the 30 days before the reduction, as the E-Commerce Rules require. It is calculated from the{' '}
                <a href="#prices-in-the-shop">price history</a>.
              </p>
            </div>
          </AdminSection>
        </div>

        <div className={styles.main}>
          <AdminSection
            id="sizes-and-stock"
            title="Sizes and stock"
            description={product.variants.length ? `${countLabel(product.stockTotal, 'unit')} in stock across ${countLabel(product.variants.filter((v) => v.offered).length, 'size')}${product.variants.every((v) => v.offered) ? '' : ' in the shop'}.` : undefined}
            actions={
              may.adjust && product.variants.length ? (
                <Link href={`/admin/products/${product.slug}/stock`} prefetch={false}>
                  Update stock
                </Link>
              ) : null
            }
          >
            <VariantsTable product={product} low={low} mayEdit={may.edit} mayAdjust={may.adjust} shopOpen={shopOpen} />
          </AdminSection>

          <div className={styles.twoUp}>
            <AdminSection id="colours" title="Colours" headingLevel={2}>
              <ColourList
                slug={product.slug}
                colours={product.colours.map((c) => ({
                  ...c,
                  ready: c.hidden && product.images.some((i) => i.colourId === c.id && i.role !== 'flat') && product.variants.some((v) => v.colourId === c.id && v.stock > 0),
                }))}
                editable={may.edit}
              />
              {may.edit ? (
                <ColourForm
                  key={product.sizes.length ? 'next' : 'first'}
                  slug={product.slug}
                  sizes={product.sizes}
                  inShop={product.status === 'active'}
                  firstSizes={product.sizes.length ? undefined : sizesFor(product.sizeSystem, options.chartSizes).join(', ')}
                  swatches={options.swatches}
                />
              ) : null}
            </AdminSection>
            <AdminSection title="Sizes" headingLevel={2}>
              <SizeList slug={product.slug} sizes={product.sizeRows} editable={may.edit} />
              {product.sizes.length === 0 ? <p className={styles.noSizes}>Sizes are added with the first colour.</p> : may.edit ? <SizeForm slug={product.slug} colours={product.colours} /> : null}
            </AdminSection>
          </div>

          <AdminSection
            id="photographs"
            title="Photographs"
            description="Shown in this order on the product page. The main photograph also appears on product cards."
          >
            <Photographs
              slug={product.slug}
              productName={product.name}
              images={product.images}
              colours={product.colours.map((c) => ({ id: c.id, name: c.name }))}
              editable={may.edit}
              inShop={product.status === 'active'}
            />
          </AdminSection>

          <AdminSection
            title="Details"
            actions={
              may.edit ? (
                <Link href={`/admin/products/${product.slug}/details`}>
                  Edit details<span className="visually-hidden"> of {inSentence(product.name)}</span>
                </Link>
              ) : null
            }
          >
            <DetailsSummary product={product} looks={options.products} fabrics={options.fabrics} sizeSystems={options.sizeSystems} />
            {may.edit && product.everPublished ? (
              <ChangeAddress kind="product" id={product.id} version={product.version} prefix="/products/" slug={product.slug} wasPublished />
            ) : null}
          </AdminSection>

          <AdminSection
            title="Price history"
            id="prices-in-the-shop"
            description="Every published price, newest first, with the “was” price shown beside it."
          >
            <PriceRecord name={product.name} prices={product.recordedPrices} now={now} />
          </AdminSection>

          <AdminSection title="History">
            <Timeline now={now} entries={history.map((entry) => ({ id: entry.id, at: entry.createdAt, title: entry.label, by: entry.staff.name, detail: productHistoryDetail(entry) }))} empty="No changes yet." />
          </AdminSection>
        </div>
      </div>
    </>
  )
}

/* ───────────────────────── Sale dates ───────────────────────── */

/** A sale set to start or to end by itself, with a way to cancel it, and the page that sets one. */
function SaleDates({ product, now, mayPrice }: { product: OfficeProduct; now: Date; mayPrice: boolean }) {
  const { nextSale, saleEndsAt } = product
  const hidden = { products: product.slug, seen: JSON.stringify({ [product.slug]: saleSeen({ regular: product.price, price: product.salePrice ?? product.price, endsAt: saleEndsAt, next: nextSale }) }) }
  return (
    <>
      {nextSale ? (
        <p>
          A sale at <span className="price">{formatINR(nextSale.price)}</span> is set to start. {discountDates(nextSale, now)}.
          {product.salePrice !== null ? (
            <>
              {' '}
              It replaces the current sale{nextSale.endsAt ? <>, and the price returns to <span className="price">{formatINR(product.price)}</span> when it ends</> : null}.
            </>
          ) : null}
        </p>
      ) : saleEndsAt ? (
        <p>The sale ends automatically. {discountDates({ startsAt: null, endsAt: saleEndsAt }, now)}.</p>
      ) : null}
      {mayPrice ? (
        <div className={styles.saleDates}>
          {nextSale ? <ActionButton label="Cancel the scheduled sale" pendingLabel="Cancelling sale" action={clearSaleDatesAction} hidden={hidden} variant="secondary" /> : null}
          {saleEndsAt ? <ActionButton label="Remove the end date" pendingLabel="Removing end date" action={clearSaleDatesAction} hidden={hidden} variant="secondary" /> : null}
          {product.price ? <Link href={`/admin/products/sale?products=${product.slug}`}>Set a sale with dates</Link> : null}
        </div>
      ) : null}
    </>
  )
}

/* ───────────────────────── Status ───────────────────────── */

function StatusPanel({ product, mayEdit, mayPublish, mayDelete, closed, places, shopOpen }: { product: OfficeProduct; mayEdit: boolean; mayPublish: boolean; mayDelete: boolean; closed: Side | null; places: readonly Place[]; shopOpen: boolean }) {
  const waitingInStock = product.variants.filter((v) => v.stock > 0 && v.offered).reduce((sum, v) => sum + v.waiting - v.waitingForSms, 0)
  const hiddenWith = product.category.hidden ? product.category.name : null
  const statusLine =
    product.status === 'active'
      ? hiddenWith
        ? `Published, but not in the shop, because its category, ${hiddenWith}, is hidden. Customers can view and buy it once the category is shown.`
        : 'Published. Customers can view and buy this product.'
      : product.status === 'archived'
        ? 'Archived. Not visible to customers. Its orders and history are kept.'
        : 'Draft. Not visible to customers.'
  const publish =
    product.status !== 'active' && mayPublish ? (
      <ConfirmDialog
        trigger={{ label: 'Publish', variant: 'primary', disabled: product.publishProblems.length > 0 }}
        title={`Publish ${inSentence(product.name)}?`}
        confirmLabel={`Publish ${inSentence(product.name)}`}
        pendingLabel="Publishing"
        hidden={{ product: product.slug, status: 'active' }}
        action={setStatusAction}
      >
        <p>
          {closed ? (
            <>
              It will be published at {priceInShop(product)}. {publishWhileOffLine(closed)}
            </>
          ) : hiddenWith ? (
            <>
              It will be published at {priceInShop(product)}. Customers will be able to view and buy it once its category, {hiddenWith}, is shown.
            </>
          ) : (
            <>
              Customers will be able to view and buy it immediately, at {priceInShop(product)}.
            </>
          )}
        </p>
        {product.stockTotal === 0 ? <p>No size is in stock. It will show as sold out until stock is added.</p> : null}
        {waitingInStock ? (
          <p>
            A message will be queued for {waitingInStock === 1 ? '1 customer' : `${waitingInStock} customers`} whose size is in stock{shopOpen ? '' : ', once the shop is open'}.
          </p>
        ) : null}
      </ConfirmDialog>
    ) : null
  return (
    <div className={styles.stack}>
      <p>{statusLine}</p>
      {product.status !== 'active' && product.publishProblems.length ? (
        <div className={styles.problems}>
          <p>Before you publish this product, add:</p>
          <ul>
            {product.publishProblems.map((problem) => (
              <li key={problem.label}>
                {/* A part of this page through the browser's own link, which leads there each time it is pressed. */}
                {!mayEdit ? problem.label : problem.at.startsWith('#') ? <a href={problem.at}>{problem.label}</a> : <Link href={`/admin/products/${product.slug}${problem.at}`}>{problem.label}</Link>}
              </li>
            ))}
          </ul>
        </div>
      ) : product.status !== 'active' && product.stockTotal === 0 ? (
        <p className={styles.muted}>
          Ready to publish. No size is in stock, so it would show as sold out. <a href="#sizes-and-stock">Add stock</a>
        </p>
      ) : null}
      {mayPublish && product.status === 'archived' ? (
        <p className={styles.muted}>
          /products/{product.slug} shows Page not found. <Link href={`/admin/site/addresses?from=${encodeURIComponent(`/products/${product.slug}`)}`}>Send its visitors to another page</Link>
        </p>
      ) : null}
      {mayPublish ? (
        <div className={styles.statusButtons}>
          {publish}
          {product.status !== 'draft' ? (
            <ConfirmDialog
              trigger={{ label: product.status === 'active' ? 'Unpublish' : 'Move to draft', variant: 'secondary' }}
              title={product.status === 'active' ? `Unpublish ${inSentence(product.name)}?` : `Move ${inSentence(product.name)} to draft?`}
              confirmLabel={product.status === 'active' ? `Unpublish ${inSentence(product.name)}` : 'Move to draft'}
              pendingLabel={product.status === 'active' ? 'Unpublishing' : 'Moving to draft'}
              hidden={{ product: product.slug, status: 'draft' }}
              action={setStatusAction}
            >
              <p>{product.status === 'active' ? 'It will no longer be visible to customers. You can publish it again at any time.' : 'It will remain hidden from customers until you publish it.'}</p>
              {product.status === 'active' ? <p>{AFTER_SHOP}</p> : null}
              <ShownIn places={places} />
            </ConfirmDialog>
          ) : null}
          {product.status !== 'archived' ? (
            <ConfirmDialog
              trigger={{ label: 'Archive', variant: 'text' }}
              title={`Archive ${inSentence(product.name)}?`}
              confirmLabel={`Archive ${inSentence(product.name)}`}
              pendingLabel="Archiving"
              hidden={{ product: product.slug, status: 'archived' }}
              action={setStatusAction}
            >
              {product.status === 'active' ? (
                <>
                  <p>It will no longer be visible to customers. Its orders, returns and history are kept.</p>
                  <p>{AFTER_SHOP}</p>
                </>
              ) : (
                <p>It will be kept with its details, photographs and history. You can move it back to draft or publish it at any time.</p>
              )}
              <ShownIn places={places} />
            </ConfirmDialog>
          ) : null}
          {mayDelete ? <DeleteProduct slug={product.slug} name={product.name} /> : null}
        </div>
      ) : (
        <p className={styles.muted}>Only managers and owners can publish or archive products.</p>
      )}
    </div>
  )
}

/** What taking a product out of the shop means for customers who bought it or are about to. */
const AFTER_SHOP = 'Customers who bought it can still return it, or exchange it while another size is in stock. If it is in a customer’s bag, checkout asks them to remove it.'

/** Where the site shows the product or links to it, said before it leaves the shop. */
function ShownIn({ places }: { places: readonly Place[] }) {
  return <LinkedFrom places={places}>Until you publish it again, the product is left out of these places. Where a text links to it, the words stay without the link.</LinkedFrom>
}

/* ───────────────────────── Sizes and stock ───────────────────────── */

function VariantsTable({ product, low, mayEdit, mayAdjust, shopOpen }: { product: OfficeProduct; low: number; mayEdit: boolean; mayAdjust: boolean; shopOpen: boolean }) {
  const several = product.colours.length > 1
  const colourOf = (v: OfficeVariant) => product.colours.find((c) => c.id === v.colourId)
  const rows = [...product.variants].sort((a, b) => {
    const ca = colourOf(a)?.sort ?? 0
    const cb = colourOf(b)?.sort ?? 0
    return ca - cb || a.sort - b.sort || a.id - b.id
  })
  const title = (v: OfficeVariant) => variantTitle(product.name, v.size, several ? (colourOf(v)?.name ?? null) : null)
  return (
    <DataTable<OfficeVariant>
      className={styles.adjustable}
      caption={`Sizes and stock of ${inSentence(product.name)}`}
      rows={rows}
      rowKey={(v) => v.id}
      columns={[
        ...(several ? [{ key: 'colour', header: 'Colour', phone: 'title' as const, cell: (v: OfficeVariant) => colourOf(v)?.name ?? '' }] : []),
        {
          key: 'size',
          header: 'Size',
          phone: 'title',
          width: '4rem',
          cell: (v) => (v.offered ? v.size : <span className={styles.offered}>{v.size} <Chip tone="neutral">Hidden</Chip></span>),
        },
        { key: 'sku', header: 'SKU', cell: (v) => (mayEdit ? <SkuForm slug={product.slug} variantId={v.id} sku={v.sku} title={title(v)} /> : v.sku) },
        {
          key: 'stock',
          header: 'Stock',
          align: 'end',
          cell: (v) => (
            <>
              <span className={styles.stockCell}>
                <Link href={`/admin/stock/${v.id}`} prefetch={false} className={styles.stockLink}>
                  <Count n={v.stock} />
                  <span className="visually-hidden"> in stock, history of {inSentence(title(v))}</span>
                </Link>
                {stockStatus(v.stock, low) === 'in_stock' ? null : <StatusChip kind="stock" status={stockStatus(v.stock, low)} />}
              </span>
              {v.toPack.quantity ? <span className={styles.toPack}><Typeset text={toPackLine(v.toPack)!} /></span> : null}
            </>
          ),
        },
        { key: 'waiting', header: 'Notify me requests', align: 'end', cell: (v) => (v.waiting ? <strong>{countLabel(v.waiting, 'request')}</strong> : <span className={styles.muted}>None</span>) },
        ...(mayAdjust
          ? [
              {
                key: 'adjust',
                header: 'Adjust',
                width: '13rem',
                cell: (v: OfficeVariant) => (
                  <span className={styles.adjustCell}>
                    <StockAdjust variantId={v.id} stock={v.stock} toPack={v.toPack} waiting={v.waiting - v.waitingForSms} inShop={product.status === 'active' && v.offered} shopOpen={shopOpen} title={title(v)} />
                    {/* One colour in one size, when there is a choice of both and neither is hidden whole: Sky, but not in 3XL. */}
                    {mayEdit && several && product.sizes.length > 1 && (v.offered || v.hidden) ? (
                      <ShowOrHide slug={product.slug} part={{ variantId: String(v.id) }} name={title(v)} hidden={v.hidden} />
                    ) : null}
                  </span>
                ),
              },
            ]
          : []),
      ]}
      empty="No sizes yet. Add a colour and its sizes below."
    />
  )
}

/* ───────────────────────── Details ───────────────────────── */

async function DetailsSummary({ product, looks, fabrics, sizeSystems }: { product: OfficeProduct; looks: { slug: string; name: string }[]; fabrics: { id: number; name: string }[]; sizeSystems: { value: string; label: string }[] }) {
  const d = product.details
  const clothing = clothingRatesOn((await getSettings()).contact.clothingGst)
  const rate = gstRatePercent(product.gstRule, product.salePrice ?? product.price, clothing)
  const gst =
    product.gstRule.kind === 'apparel'
      ? `Clothing rate: ${clothingRatesPhrase(clothing)}. Currently ${rate}%.`
      : `Fixed rate: ${product.gstRule.ratePercent}%`
  const nameOf = (slug: string) => looks.find((p) => p.slug === slug)?.name ?? slug
  const look = (d.completeTheLook ?? []).map(nameOf)
  return (
    <KeyValue
      columns={2}
      items={[
        { label: 'Summary', value: product.summary || null },
        { label: 'Fabric', value: fabrics.find((f) => f.id === product.fabricId)?.name ?? null },
        { label: 'Composition', value: d.composition || null },
        ...(d.outer ? [{ label: 'Fabric details', value: d.outer }] : []),
        { label: 'Lining', value: d.lining ?? null },
        {
          label: 'Country of origin',
          value: d.countryOfOrigin || null,
          hint: d.manufactureMonth ? `Made in ${d.manufactureMonth}` : d.importMonth ? `Imported in ${d.importMonth}` : undefined,
        },
        { label: 'Care', value: d.care.length ? d.care.map((c) => c.label).join('. ') + '.' : null },
        { label: 'Sizes', value: sizeSystems.find((s) => s.value === asSizeSystem(product.sizeSystem, product.sizes.length))?.label ?? product.sizeSystem },
        { label: 'Fit', value: d.fit ?? null },
        { label: 'HSN', value: product.hsn ? <span className="num">{product.hsn}</span> : null },
        { label: 'GST', value: gst },
        { label: 'Badge', value: product.label },
        { label: 'Returns', value: PRODUCT_RETURNS.find((r) => r.value === productReturns(d))!.summary },
        ...(d.piecesInPack ? [{ label: 'Pieces in a pack', value: d.piecesInPack }] : []),
        ...(d.maker ? [{ label: 'Manufacturer or packer', value: `${d.maker.name}, ${d.maker.address}` }] : []),
        ...(d.facts?.length ? [{ label: 'More details', value: d.facts.map((f) => `${f.label}: ${f.text}`).join('. ') }] : []),
        { label: 'Show in New in', value: product.isNew ? 'Yes' : 'No' },
        { label: 'Complete the look', value: look.length ? look.join(', ') : null },
        { label: 'You may also like', value: d.alsoLike?.length ? d.alsoLike.map(nameOf).join(', ') : 'Chosen automatically' },
        { label: 'Web address', value: `/products/${product.slug}` },
      ]}
    />
  )
}

/* ───────────────────────── Price history ───────────────────────── */

/** The most prices listed; a product changed more often says how many are older. */
const PRICES_SHOWN = 20

/** The prices it was offered at, newest first, from when to when, with the "was" price shown beside each. */
function PriceRecord({ name, prices, now }: { name: string; prices: readonly RecordedPrice[]; now: Date }) {
  const older = prices.length - PRICES_SHOWN
  return (
    <>
      <DataTable<RecordedPrice>
        caption={`Price history of ${inSentence(name)}`}
        rows={prices.slice(0, PRICES_SHOWN)}
        rowKey={(p) => `${p.from.getTime()}-${p.price}-${p.until?.getTime() ?? 'now'}`}
        columns={[
          { key: 'price', header: 'Price', cell: (p) => <Price amount={p.price} was={p.priorPrice} size="sm" />, phone: 'title' },
          { key: 'from', header: 'From', cell: (p) => formatStamp(p.from, now) },
          { key: 'until', header: 'Until', cell: (p) => (p.until ? formatStamp(p.until, now) : 'Current') },
        ]}
        empty="No prices yet. Price history starts when the product is published."
      />
      {older > 0 ? <p className={styles.muted}>{countLabel(older, 'older price')} not shown.</p> : null}
    </>
  )
}
