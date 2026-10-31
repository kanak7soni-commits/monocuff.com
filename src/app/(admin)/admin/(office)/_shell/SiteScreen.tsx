import { Suspense, type ReactNode } from 'react'
import { changedLine } from '@/lib/site/versions'
import { ADMIN_GROUPS, can, type AdminSectionKey } from '@/server/admin/permissions'
import { lastChange, sectionByKey } from '@/server/admin/site/overview'
import { getStaff, requireStaff } from '@/server/admin/session'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import styles from './SiteScreen.module.css'

/*
 * The top of every Site and Settings screen (and Categories, Fabrics, Size guide, Newsletter), so
 * each says the same three things in the same place (CONTENT.md, Office navigation): what it
 * changes on the shop, in one line; where to see it there ("View on the shop", a new tab); and
 * when and by whom it was last changed. The words come from ADMIN_SECTIONS
 * (src/server/admin/permissions.ts), the last change from the audit log
 * (src/server/admin/site/overview.ts).
 *
 *   <SiteScreenHeader section="site-announcement" />
 *   <Suspense fallback={…}><Editor /></Suspense>
 *
 * The last change reads the database at request time, so it streams in its own Suspense.
 */

export interface SiteScreenHeaderProps {
  section: AdminSectionKey
  /** The h1, when it is not the section's label (an item inside it: "About Tenter"). */
  title?: ReactNode
  /** Breadcrumbs after the group's ("Pages" then the page's title); the section's own label by default. */
  trail?: { label: string; href?: string }[]
  /** Where to see it on the shop, when not the section's own (a page's address). Null for none. */
  shopHref?: string | null
  /** Status chips beside the title. */
  status?: ReactNode
  /** More actions after "View on the shop" (at most one primary button per view). */
  actions?: ReactNode
  /** Leave out the "Last changed" line (a list whose rows say it). */
  noLastChange?: boolean
}

export function SiteScreenHeader({ section: key, title, trail, shopHref, status, actions, noLastChange = false }: SiteScreenHeaderProps) {
  const section = sectionByKey(key)
  const group = ADMIN_GROUPS.find((g) => g.key === section.group)!
  const description = 'description' in section ? section.description : undefined
  const shop = shopHref === undefined ? ('shopHref' in section ? section.shopHref : undefined) : shopHref
  const crumbs = [{ label: group.label, href: group.href }, ...(trail ?? [{ label: section.label }])]
  return (
    <>
      <PageHeader
        breadcrumbs={crumbs}
        title={title ?? section.label}
        status={status}
        description={description}
        className={styles.header}
        actions={
          shop || actions ? (
            <>
              {shop ? <ViewOnShop href={shop} /> : null}
              {actions}
            </>
          ) : undefined
        }
      />
      {noLastChange ? null : (
        <Suspense fallback={<Skeleton width="16rem" height={14} className={styles.changedSkeleton} />}>
          <LastChanged section={key} />
        </Suspense>
      )}
    </>
  )
}

/** "View on the shop": the shop page in a new tab, so the editor stays open. */
export function ViewOnShop({ href, label = 'View on the shop' }: { href: string; label?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener" className={styles.shopLink}>
      {label}
      <Icon name="arrow-right" size={16} />
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  )
}

/**
 * "Last changed today at 3:40 pm by Priya Nair." from the audit log. Staff names are office data,
 * so it is shown only to a staff member who may open the screen (the proxy checks too).
 */
export async function LastChanged({ section }: { section: AdminSectionKey }) {
  const viewer = await getStaff()
  if (!viewer || !can(viewer.role, sectionByKey(section).permission)) return null
  const change = await lastChange(section).catch(() => null)
  return <p className={styles.changed}>{changedLine(change?.at ?? null, change?.by ?? null)}</p>
}

/**
 * A Site or Settings screen still being built: its header (what it changes on the shop, View on the
 * shop, last changed) and a note once access is checked. Each later assignment replaces its page.tsx.
 */
export function SitePlaceholder({ section, path }: { section: AdminSectionKey; path: string }) {
  const { permission } = sectionByKey(section)
  return (
    <>
      <SiteScreenHeader section={section} />
      <Suspense fallback={<Skeleton lines={2} width="40%" />}>
        <Checked section={section} path={path} permission={permission} />
      </Suspense>
    </>
  )
}

async function Checked({ path, permission }: { section: AdminSectionKey; path: string; permission: Parameters<typeof requireStaff>[0] }) {
  await requireStaff(permission, path)
  return (
    <Notice tone="info" title="This screen is being set up.">
      Until it is ready, the shop keeps showing what it shows today.
    </Notice>
  )
}
