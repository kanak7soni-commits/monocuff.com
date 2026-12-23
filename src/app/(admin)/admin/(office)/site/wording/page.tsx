import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import { WORDING_PARTS } from '@/lib/site/wording'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadDocumentEditor } from '@/server/admin/site/editor'
import { getShopScope } from '@/server/site/sides'
import { helpfulLinks } from '@/ui/NotFoundBody'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader, ViewOnShop } from '../../_shell/SiteScreen'
import { WordingEditor } from './WordingEditor'
import styles from './wording.module.css'

export const metadata: Metadata = { title: 'Standard wording' }

/**
 * /admin/site/wording: the wording of Page not found (with its links), the empty bag and wishlist, a
 * search without results, the error page, the introduction to signing in, the order confirmation and
 * Track an order (`settings.words`).
 * Everyone in the office can read it; managers and owners change it, in the shop as soon as it is saved.
 */
export default function WordingPage() {
  return (
    <>
      <SiteScreenHeader section="site-wording" />
      <p className={styles.note}>
        Standard button labels, such as Add to bag, cannot be changed. The buttons on the home page and other pages are edited in <Link href="/admin/site/home">Home page</Link> and{' '}
        <Link href="/admin/site/pages">Pages</Link>.
      </p>
      <Suspense fallback={<Skeleton lines={14} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/site/wording')
  const [{ document, history, context }, scope] = await Promise.all([loadDocumentEditor('settings.words'), getShopScope()])
  const canEdit = can(staff.role, 'content.edit')
  const { notFound } = document.value
  return (
    <WordingEditor
      // The links Page not found shows today: the shop's usual ones until the owner has chosen some.
      value={{ ...document.value, notFound: { ...notFound, links: (await helpfulLinks(scope, notFound.links)).map((link) => ({ ...link })) } }}
      version={document.info.version}
      state={canEdit && !document.info.hasDraft ? 'Changes appear in the shop as soon as you save.' : draftLine(document.info)}
      facts={context.facts}
      linkChoices={context.linkChoices}
      views={Object.fromEntries(WORDING_PARTS.flatMap(({ key, title, view }) => (view ? [[key, <ViewOnShop key={key} href={view} of={title} />]] : [])))}
      history={historyRows(history)}
      readOnly={canEdit ? null : 'You can view the standard wording. Only managers and owners can edit it.'}
    />
  )
}
