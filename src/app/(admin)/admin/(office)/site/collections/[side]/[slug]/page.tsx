import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { showsSoldOutLast } from '@/content/collections'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { authorizeStaff, requireStaff } from '@/server/admin/session'
import { listSales } from '@/server/admin/sales'
import { collectionOrder, listStandingCollections } from '@/server/admin/site/collections'
import { linksSentence, menuLinksTo } from '@/server/admin/site/menu-links'
import { collectionLinks, listPickedCollections } from '@/server/admin/site/picked-collections'
import { placesSentence } from '@/server/admin/site/usage'
import { loadCollectionEditor, officeCollections } from '@/server/admin/site/home-editors'
import { pickedProducts } from '@/server/admin/site/products'
import { AdminSection } from '@/ui/admin/AdminSection'
import { Skeleton } from '@/ui/Skeleton'
import catalogue from '../../../../_catalogue/catalogue.module.css'
import { CollectionVisibility } from '../../../../_catalogue/CollectionVisibility'
import { WordHistory } from '../../../../_catalogue/WordHistory'
import { ChangeAddress } from '../../../../_shell/ChangeAddress'
import { SiteScreenHeader } from '../../../../_shell/SiteScreen'
import { CollectionEditor } from '../../CollectionEditor'
import { CollectionName } from '../../CollectionName'
import { CollectionProducts } from '../../CollectionProducts'
import { CollectionRemoved } from '../../CollectionRemoved'
import { PickedProducts } from '../../PickedProducts'
import { SalePrices } from '../../SalePrices'
import { collectionLabel } from '../../labels'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { side, slug } = await params
  const collection = (await authorizeStaff('content.view')).ok ? (await officeCollections()).find((c) => c.side === side && c.slug === slug) : null
  return { title: collection ? `${collectionLabel(collection)}, collection` : 'Collection' }
}

type Params = Promise<{ side: string; slug: string }>

/**
 * /admin/site/collections/men/oxford-shirts: one collection: its products in order and its words
 * (its introduction, its Shop the look section), with a name and Show or Hide for New in, Sale and
 * All products (a category's are in Catalogue, Categories). A hand-picked collection has all of it
 * here, with its products chosen and Remove. Read at request time inside Suspense.
 * Everyone in the office can read them; managers and owners change them.
 */
export default function CollectionScreen({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Screen params={params} />
    </Suspense>
  )
}

async function Screen({ params }: { params: Params }) {
  const { side, slug } = await params
  const staff = await requireStaff('content.view', `/admin/site/collections/${encodeURIComponent(side)}/${encodeURIComponent(slug)}`)
  const [data, collections] = await Promise.all([loadCollectionEditor(side, slug), officeCollections()])
  if (!data) notFound()
  const { kind } = data.collection
  const [order, others] = await Promise.all([collectionOrder(slug), kind === 'category' ? [] : kind === 'picked' ? listPickedCollections() : listStandingCollections()])
  const own = others.find((collection) => collection.slug === slug)
  const [menus, links] = await Promise.all([menuLinksTo(data.collection.path), kind === 'picked' ? collectionLinks(slug) : []])
  const [products, sales] = await Promise.all([pickedProducts(order.slugs), slug === 'sale' ? listSales() : null])
  const canEdit = can(staff.role, 'content.edit')
  const label = collectionLabel(data.collection)
  const linked = linksSentence(menus, data.collection.hidden)
  return (
    <>
      <SiteScreenHeader section="site-collections" title={label} trail={[{ label: 'Collections', href: '/admin/site/collections' }, { label }]} shopHref={data.collection.hidden ? null : data.collection.path} />
      {own ? (
        <AdminSection title="Name and visibility">
          <div className={catalogue.stack}>
          {kind === 'picked' ? (
            <div className={catalogue.addressLine}>
              <span className={catalogue.muted}>Web address</span>
              <span className={catalogue.address}>{own.path}</span>
              {canEdit ? <ChangeAddress kind="collection" version={own.version} prefix="/men/" slug={own.slug} wasPublished /> : null}
            </div>
          ) : null}
          <CollectionName key={own.slug} slug={own.slug} name={own.name} inSentence={'inSentence' in own ? own.inSentence : undefined} version={own.version} readOnly={!canEdit} />
          <p className={catalogue.note}>
            {own.hidden ? `${own.name} is hidden. Customers cannot see its page at ${own.path} or any link to it.` : `Visible to customers at ${own.path}.`}
            {' '}
            {linked.says}
            {linked.to && canEdit ? <> {linked.to}, open <Link href="/admin/site/menus">Site, Menus and footer</Link>.</> : null}
          </p>
          {canEdit ? <CollectionVisibility collection={own} /> : null}
          </div>
        </AdminSection>
      ) : null}
      {sales ? <SalePrices sales={sales} now={new Date()} canPrice={can(staff.role, 'products.price')} /> : null}
      {kind === 'picked' ? (
        <PickedProducts key={order.slugs.join()} slug={slug} name={data.collection.name} products={products} opensWith={data.document.published.sorts?.[data.collection.key]} soldOutLast={showsSoldOutLast(data.document.published)} canEdit={canEdit} />
      ) : (
        <CollectionProducts slug={slug} name={data.collection.name} order={order} opensWith={data.document.published.sorts?.[data.collection.key]} soldOutLast={showsSoldOutLast(data.document.published)} products={products} canEdit={canEdit} canRemove={can(staff.role, 'products.edit')} />
      )}
      {/* Its own block, so Save draft and Publish stay in view with the words they save, not with the products above. */}
      <div>
      <CollectionEditor
        collection={data.collection}
        collections={collections}
        value={data.document.value}
        version={data.document.info.version}
        state={draftLine(data.document.info)}
        hasDraft={data.document.info.hasDraft}
        scheduledAt={data.document.info.scheduledAt?.toISOString() ?? null}
        waiting={data.waiting}
        facts={data.context.facts}
        linkChoices={data.context.linkChoices}
        products={data.products}
        shownProducts={data.shownProducts}
        history={historyRows(data.history)}
        readOnly={canEdit ? null : 'You can view this collection. Only managers and owners can edit it.'}
        staffId={staff.id}
        canUpload={canEdit}
      />
      </div>
      {own ? <WordHistory entity="collection" entityId={own.path} current={{ name: own.name, inSentence: 'inSentence' in own ? own.inSentence : null }} canEdit={canEdit} /> : null}
      {kind === 'picked' && own && canEdit ? (
        <AdminSection title="Remove">
          {links.length ? (
            <p className={catalogue.note}>
              {own.name} cannot be removed while {placesSentence(links)} {links.length === 1 ? 'links' : 'link'} to it. Change {links.length === 1 ? 'that link' : 'those links'} first, or hide the collection instead.
            </p>
          ) : (
            <CollectionRemoved slug={own.slug} name={own.name} path={own.path} version={own.version} />
          )}
        </AdminSection>
      ) : null}
    </>
  )
}
