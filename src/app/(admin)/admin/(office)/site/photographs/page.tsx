import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { coverSizes } from '@/lib/images'
import { oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listLibrary } from '@/server/admin/site/media'
import { placesSentence } from '@/server/admin/site/usage'
import { AdminSection } from '@/ui/admin/AdminSection'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { UploadSection } from './PhotographForms'
import styles from './photographs.module.css'

export const metadata: Metadata = { title: 'Photographs' }

const KINDS = ['uploaded', 'built-in'] as const
const PATH = '/admin/site/photographs'

/**
 * /admin/site/photographs: the photographs library. Every editorial photograph the home pages,
 * collections, pages and journal can use: those uploaded here (newest first) and those that come
 * with the shop, each with where it is used. Managers and owners upload; `?q=` searches names,
 * descriptions and photographers, `?kind=uploaded|built-in` narrows the list.
 */
export default function PhotographsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <SiteScreenHeader section="site-photographs" shopHref={null} />
      <Suspense fallback={<Skeleton lines={10} />}>
        <Library searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Library({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const staff = await requireStaff('content.view', PATH)
  const params = await searchParams
  const q = param(params, 'q') ?? ''
  const kind = oneOf(params, 'kind', KINDS)
  const photos = await listLibrary({ q, kind: kind ?? 'all' })
  const canEdit = can(staff.role, 'content.edit')
  const now = new Date()
  const filtered = Boolean(q || kind)

  return (
    <>
      {canEdit ? (
        <AdminSection title="Upload a photograph" description="It is added to the library for every editor. Choose it from a page, story or home page afterwards, or upload straight from there.">
          <UploadSection />
        </AdminSection>
      ) : null}
      <AdminSection title="The library" description={canEdit ? undefined : 'You can see the photographs but not change them. Managers and owners can.'}>
        <FiltersBar action={PATH} label="Find photographs" active={[q, kind].filter(Boolean).length}>
          <FilterSearch name="q" label="Search" hint="Name, description or photographer" defaultValue={q || undefined} />
          <FilterSelect
            name="kind"
            label="Photographs"
            allLabel="All photographs"
            options={[
              { value: 'uploaded', label: 'Uploaded here' },
              { value: 'built-in', label: 'Came with the shop' },
            ]}
            defaultValue={kind}
          />
        </FiltersBar>
        <p className={styles.count} aria-live="polite">
          {photos.length === 1 ? '1 photograph' : `${photos.length} photographs`}
          {filtered ? ' match.' : '.'}
        </p>
        {photos.length === 0 ? (
          <p className={styles.empty}>
            No photographs match. <Link href={PATH}>Show every photograph</Link>
          </p>
        ) : (
          <ul className={styles.grid}>
            {photos.map((photo, index) => {
              const used = photo.usedIn.length ? `Used in ${placesSentence(photo.usedIn)}.` : 'Not used anywhere yet.'
              return (
                <li key={photo.src} className={styles.card}>
                  <div className={styles.frame}>
                    <Image src={photo.src} alt={photo.alt || ''} width={photo.width} height={photo.height} sizes={coverSizes('(min-width: 1440px) 290px, (min-width: 1080px) 22vw, (min-width: 768px) 30vw, 46vw', photo, 4 / 5)} quality={60} loading={index < 8 ? 'eager' : 'lazy'} className={styles.image} />
                  </div>
                  <h3 className={styles.name}>{photo.kind === 'uploaded' && photo.id != null ? <Link href={`${PATH}/${photo.id}`}>{photo.name}</Link> : photo.name}</h3>
                  <p className={styles.meta}>
                    {photo.kind === 'uploaded'
                      ? `Uploaded ${photo.createdAt ? formatStamp(photo.createdAt, now) : ''}${photo.uploadedBy ? ` by ${photo.uploadedBy}` : ''}.`
                      : 'Came with the shop. It cannot be changed or removed.'}
                  </p>
                  <p className={styles.meta}>{used}</p>
                </li>
              )
            })}
          </ul>
        )}
      </AdminSection>
    </>
  )
}
