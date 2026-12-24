import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { collectionIntroduction, collectionKey } from '@/content/collections'
import { plainText } from '@/content/text'
import { withFacts } from '@/lib/site/facts'
import { currentFacts } from '@/server/admin/site/engine'
import { countLabel } from '@/lib/admin-format'
import { sizeSystemOptions } from '@/lib/admin-products'
import { rowIdIn } from '@/lib/ids'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { categoryLinks, getOfficeCategory } from '@/server/admin/site/categories'
import { getSizeCharts } from '@/server/site'
import { readDocument } from '@/server/admin/site/documents'
import { pickedProducts } from '@/server/admin/site/products'
import { listOfficeFabrics } from '@/server/admin/site/fabrics'
import { menuLinksTo } from '@/server/admin/site/menu-links'
import { placesSentence, type Place } from '@/server/admin/site/usage'
import { getShopStatus } from '@/server/shop-status'
import { AdminSection } from '@/ui/admin/AdminSection'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Skeleton } from '@/ui/Skeleton'
import { ChangeAddress } from '../../_shell/ChangeAddress'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { CategoryVisibility } from '../../_catalogue/CategoryVisibility'
import { WordHistory } from '../../_catalogue/WordHistory'
import styles from '../../_catalogue/catalogue.module.css'
import { CategoryDetailsForm } from '../CategoryForm'
import { CategoryRemoved } from './CategoryRemoved'
import { ReadyForShop } from './ReadyForShop'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return titleOf('category', (await params).id, 'Category', (name) => `${name}, category`)
}

/**
 * /admin/categories/<id>: one category: its name and description, what its items are called and what
 * a new product in it starts with (saved at once), its address
 * (fixed), whether it is on the shop (show or hide the whole section, its products included), its
 * preview, its products, what it still needs for the shop (./ReadyForShop.tsx), Remove (only when no product is in it) and what was changed. Everyone in
 * the office reads it; managers and owners change it.
 */
export default function CategoryScreen({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Screen params={params} />
    </Suspense>
  )
}

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const staff = await requireStaff('content.view', `/admin/categories/${encodeURIComponent(raw)}`)
  const id = rowIdIn(raw)
  if (id === null) notFound()
  const category = await getOfficeCategory(id)
  if (!category) notFound()
  const canEdit = can(staff.role, 'content.edit')
  const [shop, links, menus, fabrics, charts, words, facts, [first]] = await Promise.all([getShopStatus(), categoryLinks(category), category.path ? menuLinksTo(category.path) : { lists: [], shown: [] }, listOfficeFabrics(), getSizeCharts(), readDocument('collections'), currentFacts(), pickedProducts(category.published.slice(0, 1).map((p) => p.slug))])
  // The words customers see beside its heading: the published introduction, else its description.
  const key = collectionKey('men', category.slug)
  const shownWords = collectionIntroduction('men', category.slug, category.description, words.published)
  const introduction = shownWords ? plainText(withFacts(shownWords, facts)) : null
  const picture = words.published.pictures?.[key] ?? null
  const onShop = !category.hidden
  const published = category.published.length
  const productsHref = `/admin/products?category=${category.id}`

  return (
    <>
      <SiteScreenHeader
        section="categories"
        title={category.name}
        trail={[{ label: 'Categories', href: '/admin/categories' }, { label: category.name }]}
        shopHref={onShop ? category.path : null}
        status={category.hidden ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">Visible</Chip>}
        noLastChange
      />

      <ReadyForShop category={category} introduction={introduction} picture={picture} first={first ?? null} menus={menus} canEdit={canEdit} />

      <AdminSection title="Name and description">
        <div className={styles.addressLine}>
          <span className={styles.muted}>Web address</span>
          <span className={styles.address}>{category.path}</span>
          {canEdit && category.path ? <ChangeAddress kind="category" id={category.id} version={category.version} prefix={category.path.slice(0, -category.slug.length)} slug={category.slug} wasPublished /> : null}
        </div>
        <p className={`${styles.note} ${styles.addressNote}`}>
          The order of its products, the introduction and the Shop the look section are edited in{' '}
          <Link href={`/admin/site/collections/${category.side}/${category.slug}`}>Site, Collections</Link>.
        </p>
        {words.published.introductions[key] ? (
          <div className={styles.shownWords}>
            <h3 className={styles.groupTitle}>Introduction</h3>
            <p>{introduction}</p>
            <p className={styles.note}>
              Customers see these words beside the heading. <Link href={`/admin/site/collections/${category.side}/${category.slug}`}>Change the introduction</Link>
            </p>
          </div>
        ) : null}
        <CategoryDetailsForm
          key={category.id}
          id={category.id}
          value={category}
          introduced={Boolean(words.published.introductions[key] ?? words.value.introductions[key])}
          fabrics={fabrics}
          sizeSystems={sizeSystemOptions(charts)}
          version={category.version}
          readOnly={canEdit ? null : 'You can view this category. Only managers and owners can edit it.'}
        />
      </AdminSection>

      <AdminSection title="Visibility">
        <div className={styles.stack}>
          {category.hidden ? (
            <p className={styles.note} data-testid="hidden-category-note">
              Hidden from the shop. Customers cannot see its page at {category.path}, its links or {published === 0 ? 'any product published in it' : published === 1 ? 'its product' : `its ${published} published products`}. Everything becomes visible together
              when you show it.
              {canEdit ? <> To send visitors to another page meanwhile, <Link href={`/admin/site/addresses?from=${encodeURIComponent(category.path!)}`}>add its address to Old addresses</Link>.</> : null}
            </p>
          ) : (
            <p className={styles.note}>
              Visible to customers at <a href={category.path!} target="_blank" rel="noopener" className={styles.inlineLink}>{category.path}<span className="visually-hidden"> (opens in a new tab)</span></a>
              {menus.shown.length ? `, linked from ${menus.shown.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : ', not linked from the menus'}.
            </p>
          )}
          {links.length ? (
            <p className={styles.note} data-testid="category-links">
              Also linked from <PlaceLinks places={links} />. {category.hidden ? `${links.length === 1 ? 'That link is' : 'Those links are'} not shown while the category is hidden.` : ''}
            </p>
          ) : null}
          <div className={styles.buttons}>
            {canEdit ? <CategoryVisibility category={category} links={links} shopOpen={shop.mode === 'open'} /> : null}
            <Button href={`/admin/preview/collections/${category.side}/${category.slug}?from=category`} variant="text">
              Preview the page
            </Button>
          </div>
        </div>
      </AdminSection>

      <AdminSection title="Products">
        <p className={styles.note}>
          {category.products === 0
            ? `No products in ${category.name} yet. To add one, choose ${category.name} as the product’s category.`
            : `${countLabel(category.products, 'product')} in ${category.name}, ${published === category.products ? (published === 1 ? 'published' : 'all published') : `${published} published`}${category.hidden && published ? `. ${published === 1 ? 'It will' : 'They will'} appear in the shop when you show ${category.name}` : ''}.`}{' '}
          <Link href={category.products === 0 ? `/admin/products/new?category=${category.id}` : productsHref}>{category.products === 0 ? 'Add product' : `View ${category.products === 1 ? 'it' : 'them'} in Products`}</Link>
        </p>
      </AdminSection>

      {canEdit ? (
        <AdminSection title="Remove">
          {category.products > 0 ? (
            <p className={styles.note}>
              {category.name} cannot be removed while {countLabel(category.products, 'product')} {category.products === 1 ? 'is' : 'are'} in it. <Link href={productsHref}>Move {category.products === 1 ? 'it' : 'them'} to another category</Link> first, or hide the category instead.
            </p>
          ) : links.length ? (
            <p className={styles.note}>
              {category.name} cannot be removed while {placesSentence(links)} {links.length === 1 ? 'links' : 'link'} to it. Change {links.length === 1 ? 'that link' : 'those links'} first, or hide the category instead.
            </p>
          ) : (
            <CategoryRemoved id={category.id} name={category.name} version={category.version} path={category.path} menus={menus.lists} />
          )}
        </AdminSection>
      ) : null}

      <WordHistory entity="category" entityId={String(category.id)} current={{ ...category }} canEdit={canEdit} />
    </>
  )
}

/** "About us (page) and the women’s home page", each linked to where it is changed in the office. */
function PlaceLinks({ places }: { places: readonly Place[] }) {
  const unique = places.filter((place, index) => places.findIndex((p) => p.label === place.label) === index)
  return (
    <>
      {unique.map((place, index) => (
        <span key={place.label}>
          {index === 0 ? '' : index === unique.length - 1 ? ' and ' : ', '}
          <Link href={place.officeHref}>{place.label}</Link>
        </span>
      ))}
    </>
  )
}
