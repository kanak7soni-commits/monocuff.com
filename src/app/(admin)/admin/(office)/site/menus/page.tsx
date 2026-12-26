import type { Metadata } from 'next'
import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadDocumentEditor } from '@/server/admin/site/editor'
import { pickedProducts } from '@/server/admin/site/products'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { SectionLinks } from '../../settings/_form/SectionLinks'
import { MenusEditor } from './MenusEditor'
import { searchesThatFind } from '@/server/listing'
import { readCategoryPaths } from '@/server/listing-paths'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Menus and footer' }

const PARTS = [
  { href: '#menus-nav', label: 'Navigation' },
  { href: '#menus-phone', label: 'Phone menu' },
  { href: '#menus-search', label: 'Popular searches' },
  { href: '#menus-social', label: 'Social media' },
  { href: '#menus-footer', label: 'Footer' },
]
const RELATED = [
  { href: '/admin/site/announcement', label: 'Announcement' },
  { href: '/admin/settings/store', label: 'Store name and logo' },
  { href: '/admin/settings/contact', label: 'Contact details' },
]

/**
 * /admin/site/menus: the menu, the phone menu's links,
 * popular searches and the footer. Everyone in the office can see it; managers and owners change it.
 * Kept as a draft, with a preview, until it is published or its time comes; then the header (its
 * static placeholder included), the phone menu, search and the footer show it on the next page load.
 */
export default function MenusPage() {
  return (
    <>
      <SiteScreenHeader section="site-menus" />
      <SectionLinks parts={PARTS} related={RELATED} />
      <Suspense fallback={<Skeleton lines={20} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/site/menus')
  const [{ document, history, context }, scope, categoryPaths] = await Promise.all([loadDocumentEditor('settings.menus'), getShopScope(), readCategoryPaths()])
  const canEdit = can(staff.role, 'content.edit')
  // A popular search that finds nothing in the shop as it is is not offered (spec/SIDES.md §4.6): say so here.
  const found = await searchesThatFind(document.value.popularSearches, scope)
  const notOffered = document.value.popularSearches.filter((s) => !found.includes(s)).map((s) => s.query.trim())
  const products = await pickedProducts(document.value.nav.men.flatMap(({ panel }) => (panel?.kind === 'product' ? [panel.slug] : [])))
  return (
    <MenusEditor
      value={document.value}
      version={document.info.version}
      state={draftLine(document.info)}
      hasDraft={document.info.hasDraft}
      scheduledAt={document.info.scheduledAt?.toISOString() ?? null}
      facts={context.facts}
      linkChoices={context.linkChoices}
      history={historyRows(history)}
      readOnly={canEdit ? null : 'You can view the menus and footer. Only managers and owners can edit them.'}
      staffId={staff.id}
      notOffered={notOffered}
      categoryPaths={categoryPaths}
      products={Object.fromEntries(products.map((product) => [product.slug, product]))}
    />
  )
}
