import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { setStatusAction } from '@/app/actions/admin/products'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { SIZE_SYSTEMS, sizesFor, toPackLine, variantTitle } from '@/lib/admin-products'
import { asSizeSystem } from '@/lib/sizes'
import { gstRatePercent } from '@/lib/gst'
import { formatINR } from '@/lib/money'
import type { AuditEntry } from '@/server/admin/audit'
import { can } from '@/server/admin/permissions'
import { getOfficeProduct, productFormOptions, productHistory, type OfficeProduct, type OfficeVariant } from '@/server/admin/products'
import { whereProductShown, type Place } from '@/server/admin/site/usage'
import { requireStaff } from '@/server/admin/session'
import type { RecordedPrice } from '@/server/price-history'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Notice } from '@/ui/Notice'
import { Chip, StatusChip, stockStatus } from '@/ui/admin/StatusChip'
import { StockAdjust } from '@/ui/admin/StockAdjust'
import { Timeline } from '@/ui/admin/Timeline'
import { Button } from '@/ui/Button'
import { Price } from '@/ui/Price'
import { Skeleton } from '@/ui/Skeleton'
import { priceInHistory, priceInShop, type RecordedChange } from '../price-words'
import { DeleteProduct, DuplicateProduct } from './CopyAndDelete'
import { Photographs } from './Photographs'
import { ColourForm, ColourList, PriceForm, ShowOrHide, SizeForm, SizeList, SkuForm } from './ProductParts'
import styles from './product.module.css'
import { notOnShopLine, productBanner, publishWhileOffLine } from '@/lib/admin-sides'
import type { Side } from '@/lib/sides'
import { getShopScope } from '@/server/site/sides'

type Params = Promise<{ slug: string }>

export const metadata: Metadata = { title: 'Product' }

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
  const [history, options, scope, places] = await Promise.all([productHistory(product.id), productFormOptions(), getShopScope(), product.status === 'active' ? whereProductShown(product.slug) : []])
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
            <StatusPanel product={product} mayEdit={may.edit} mayPublish={may.publish} mayDelete={may.create && !product.everPublished} closed={closed} places={places} />
          </AdminSection>
          <AdminSection id="price" title="Price" description={may.price ? undefined : 'Only managers and owners can change prices.'}>
            <div className={styles.stack}>
              {may.price ? (
                <PriceForm
                  slug={product.slug}
                  name={product.name}
                  price={product.price}
                  salePrice={product.salePrice}
                  priorPrice={product.priorPrice}
                  lowest={product.lowestRecentPrice}
                  inShop={product.status === 'active'}
                />
              ) : (
                <KeyValue
                  items={[
                    { label: 'Price', value: product.price ? <Price amount={product.price} size="sm" /> : null },
                    { label: 'Sale price', value: product.salePrice != null ? <Price amount={product.salePrice} was={product.priorPrice} size="sm" /> : null },
                  ]}
                />
              )}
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
            <VariantsTable product={product} mayEdit={may.edit} mayAdjust={may.adjust} />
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
                  Edit details<span className="visually-hidden"> of {product.name}</span>
                </Link>
              ) : null
            }
          >
            <DetailsSummary product={product} looks={options.products} fabrics={options.fabrics} />
          </AdminSection>

          <AdminSection
            title="Price history"
            id="prices-in-the-shop"
            description="Every published price, newest first, with the “was” price shown beside it."
          >
            <PriceRecord name={product.name} prices={product.recordedPrices} now={now} />
          </AdminSection>

          <AdminSection title="History">
            <Timeline now={now} entries={history.map((entry) => ({ id: entry.id, at: entry.createdAt, title: entry.label, by: entry.staff.name, detail: historyDetail(entry) }))} empty="No changes yet." />
          </AdminSection>
        </div>
      </div>
    </>
  )
}

/* ───────────────────────── Status ───────────────────────── */

function StatusPanel({ product, mayEdit, mayPublish, mayDelete, closed, places }: { product: OfficeProduct; mayEdit: boolean; mayPublish: boolean; mayDelete: boolean; closed: Side | null; places: readonly Place[] }) {
  const waitingInStock = product.variants.filter((v) => v.stock > 0 && v.offered).reduce((sum, v) => sum + v.waiting, 0)
  const statusLine =
    product.status === 'active'
      ? 'Published. Customers can view and buy this product.'
      : product.status === 'archived'
        ? 'Archived. Not visible to customers. Its orders and history are kept.'
        : 'Draft. Not visible to customers.'
  const publish =
    product.status !== 'active' && mayPublish ? (
      <ConfirmDialog
        trigger={{ label: 'Publish', variant: 'primary', disabled: product.publishProblems.length > 0 }}
        title={`Publish ${product.name}?`}
        confirmLabel={`Publish ${product.name}`}
        pendingLabel="Publishing"
        hidden={{ product: product.slug, status: 'active' }}
        action={setStatusAction}
      >
        <p>
          {closed ? (
            <>
              It will be published at {priceInShop(product)}. {publishWhileOffLine(closed)}
            </>
          ) : (
            <>
              Customers will be able to view and buy it immediately, at {priceInShop(product)}.
            </>
          )}
        </p>
        {product.stockTotal === 0 ? <p>No size is in stock. It will show as sold out, with Notify me, until stock is added.</p> : null}
        {waitingInStock ? (
          <p>
            {waitingInStock === 1 ? '1 customer' : `${waitingInStock} customers`} will be notified that their size is in stock.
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
              <li key={problem.label}>{mayEdit ? <Link href={`/admin/products/${product.slug}${problem.at}`}>{problem.label}</Link> : problem.label}</li>
            ))}
          </ul>
        </div>
      ) : product.status !== 'active' && product.stockTotal === 0 ? (
        <p className={styles.muted}>
          Ready to publish. No size is in stock, so it would show as sold out. <a href="#sizes-and-stock">Add stock</a>
        </p>
      ) : null}
      {mayPublish ? (
        <div className={styles.statusButtons}>
          {publish}
          {product.status !== 'draft' ? (
            <ConfirmDialog
              trigger={{ label: product.status === 'active' ? 'Unpublish' : 'Move to draft', variant: 'secondary' }}
              title={product.status === 'active' ? `Unpublish ${product.name}?` : `Move ${product.name} to draft?`}
              confirmLabel={product.status === 'active' ? `Unpublish ${product.name}` : 'Move to draft'}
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
              title={`Archive ${product.name}?`}
              confirmLabel={`Archive ${product.name}`}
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
  if (!places.length) return null
  return (
    <>
      <p>It is shown in or linked from these parts of the site, which will leave it out. A link in the text of a page or story will no longer open.</p>
      <ul className={styles.places}>
        {places.map((place) => (
          <li key={place.officeHref + place.label}>
            <Link href={place.officeHref}>{place.label}</Link>
          </li>
        ))}
      </ul>
    </>
  )
}

/* ───────────────────────── Sizes and stock ───────────────────────── */

function VariantsTable({ product, mayEdit, mayAdjust }: { product: OfficeProduct; mayEdit: boolean; mayAdjust: boolean }) {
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
      caption={`Sizes and stock of ${product.name}`}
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
                  <span className="num">{v.stock.toLocaleString('en-IN')}</span>
                  <span className="visually-hidden"> in stock, history of {title(v)}</span>
                </Link>
                {stockStatus(v.stock) === 'in_stock' ? null : <StatusChip kind="stock" status={stockStatus(v.stock)} />}
              </span>
              {v.toPack.quantity ? <span className={styles.toPack}>{toPackLine(v.toPack)}</span> : null}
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
                    <StockAdjust variantId={v.id} stock={v.stock} toPack={v.toPack} waiting={v.waiting} inShop={product.status === 'active' && v.offered} title={title(v)} />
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

function DetailsSummary({ product, looks, fabrics }: { product: OfficeProduct; looks: { slug: string; name: string }[]; fabrics: { id: number; name: string }[] }) {
  const d = product.details
  const rate = gstRatePercent(product.gstRule, product.salePrice ?? product.price)
  const gst =
    product.gstRule.kind === 'apparel'
      ? `Clothing rate: 5% up to ₹2,500 before tax, 18% above. Currently ${rate}%.`
      : `Fixed rate: ${product.gstRule.ratePercent}%`
  const look = (d.completeTheLook ?? []).map((slug) => looks.find((p) => p.slug === slug)?.name ?? slug)
  return (
    <KeyValue
      columns={2}
      items={[
        { label: 'Summary', value: product.summary || null },
        { label: 'Fabric', value: fabrics.find((f) => f.id === product.fabricId)?.name ?? null },
        { label: 'Composition', value: d.composition || null },
        { label: 'Lining', value: d.lining ?? null },
        {
          label: 'Country of origin',
          value: d.countryOfOrigin || null,
          hint: d.manufactureMonth ? `Made in ${d.manufactureMonth}` : d.importMonth ? `Imported in ${d.importMonth}` : undefined,
        },
        { label: 'Care', value: d.care.length ? d.care.map((c) => c.label).join('. ') + '.' : null },
        { label: 'Sizes', value: SIZE_SYSTEMS.find((s) => s.value === asSizeSystem(product.sizeSystem, product.sizes.length))?.label ?? product.sizeSystem },
        { label: 'Fit', value: d.fit ?? null },
        { label: 'HSN', value: product.hsn ? <span className="num">{product.hsn}</span> : null },
        { label: 'GST', value: gst },
        { label: 'Badge', value: product.label },
        { label: 'Show in New in', value: product.isNew ? 'Yes' : 'No' },
        { label: 'Complete the look', value: look.length ? look.join(', ') : null },
        { label: 'Web address', value: `/products/${product.slug}`, hint: product.everPublished ? 'Cannot be changed.' : 'Can be changed until the product is published.' },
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
        caption={`Price history of ${name}`}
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

/* ───────────────────────── History ───────────────────────── */

/** One line about what an entry changed: "₹68,500 to ₹59,000", "Summary and description". */
function historyDetail(entry: AuditEntry): string | undefined {
  const d = entry.detail as Record<string, unknown>
  switch (entry.action) {
    case 'product.price_changed': {
      return sentence([`${priceInHistory(d.from as RecordedChange)} to ${priceInHistory(d.to as RecordedChange)}`])
    }
    case 'product.created':
      return [d.price ? formatINR(Number(d.price)) : '', d.colour ? `in ${String(d.colour)}, sizes ${((d.sizes as string[] | undefined) ?? []).join(', ')}` : ''].filter(Boolean).join(', ') || undefined
    case 'product.duplicated':
      return `Copied from ${(d.from as { name: string }).name}`
    case 'product.updated': {
      const changed = (d.changed as string[] | undefined) ?? []
      const slug = d.slug as { from: string; to: string } | undefined
      const fields = changed.map(fieldWords)
      if (slug) fields.push(`web address from ${slug.from}`)
      return fields.length ? sentence(fields) : 'No changes'
    }
    case 'product.published':
      return d.notified ? `${countLabel(Number(d.notified), 'customer')} notified` : undefined
    case 'product.image_added':
      return `As ${String(d.role) === 'main' ? 'the main photograph' : String(d.role) === 'alternate' ? 'the second view' : 'a gallery photograph'}`
    case 'product.colour_added':
      return String(d.colour ?? '')
    case 'product.colour_changed': {
      const from = d.from as { name: string }
      const to = d.to as { name: string }
      return from.name === to.name ? `${to.name}, swatch colour` : `${from.name} to ${to.name}`
    }
    case 'variant.created':
      return `Size ${String(d.size ?? '')}`
    case 'variant.updated': {
      const size = d.size as { from: string; to: string } | undefined
      const sku = d.sku as { from: string; to: string } | undefined
      if (size) return `Size ${size.from} renamed to ${size.to}`
      if (sku) return `SKU ${sku.from} to ${sku.to}`
      return undefined
    }
    case 'product.colours_reordered':
    case 'product.sizes_reordered':
      return ((d.order as string[] | undefined) ?? []).join(', ')
    default:
      return undefined
  }
}

const FIELD_WORDS: Record<string, string> = {
  name: 'name',
  fabricLine: 'fabric line',
  side: 'side',
  categoryId: 'category',
  fabricId: 'fabric',
  summary: 'summary',
  searchWords: 'search words',
  sizeSystem: 'size system',
  hsn: 'HSN',
  genericName: 'generic name',
  gstRule: 'GST',
  label: 'badge',
  isNew: 'New in',
  description: 'description',
  features: 'features',
  composition: 'composition',
  outer: 'fabric details',
  lining: 'lining',
  care: 'care',
  careNote: 'care note',
  countryOfOrigin: 'country of origin',
  manufactureMonth: 'month of manufacture',
  importMonth: 'month of import',
  styleCode: 'style code',
  fit: 'fit',
  guideNote: 'size guide note',
  model: 'model details',
  measurements: 'measurements',
  completeTheLook: 'Complete the look',
}

function fieldWords(key: string): string {
  return FIELD_WORDS[key] ?? key
}

function sentence(words: string[]): string {
  const text = words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
  return text.charAt(0).toUpperCase() + text.slice(1)
}
