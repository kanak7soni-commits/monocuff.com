import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { coverSizes } from '@/lib/images'
import { LIBRARY_KINDS, LIBRARY_PAGE, type LibraryPhoto } from '@/lib/site/media'
import { lastPage, oneOf, pageParam, param, type SearchParamsRecord } from '@/lib/admin-query'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listLibrary } from '@/server/admin/site/media'
import { placesSentence } from '@/server/admin/site/usage'
import { AdminSection } from '@/ui/admin/AdminSection'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { Pagination } from '@/ui/admin/Pagination'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { UploadSection } from './PhotographForms'
import styles from './photographs.module.css'

export const metadata: Metadata = { title: 'Photographs' }

const PATH = '/admin/site/photographs'

/** A library photograph's own screen: an uploaded one by its number, one that came with the shop by its address. */
const photographHref = (photo: LibraryPhoto) => (photo.id === null ? `${PATH}/included?photo=${encodeURIComponent(photo.src)}` : `${PATH}/${photo.id}`)

/**
 * /admin/site/photographs: the photographs library. Every editorial photograph the home pages,
 * collections, pages and journal can use: those uploaded here (newest first) and those that come
 * with the shop, each with where it is used, 48 to a page. Managers and owners upload; `?q=` searches
 * names, descriptions and photographers, `?kind=` narrows the list, or shows the products' own
 * photographs, which are left out otherwise.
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
  const kind = oneOf(params, 'kind', LIBRARY_KINDS)
  const found = await listLibrary({ q, kind: kind ?? 'all' })
  const page = Math.min(pageParam(params), lastPage(found.length, LIBRARY_PAGE))
  const photos = found.slice((page - 1) * LIBRARY_PAGE, page * LIBRARY_PAGE)
  const canEdit = can(staff.role, 'content.edit')
  const now = new Date()
  const filtered = Boolean(q || kind)

  return (
    <>
      {canEdit ? (
        <AdminSection title="Upload photographs" description="Adds photographs to the library, for use on the home page, collections, pages and journal. You can also upload one while editing a page.">
          <UploadSection />
        </AdminSection>
      ) : null}
      <AdminSection title="Library" description={canEdit ? undefined : 'You can view the photographs. Only managers and owners can edit them.'}>
        <FiltersBar action={PATH} label="Find photographs" active={[q, kind].filter(Boolean).length}>
          <FilterSearch name="q" label="Search" hint="Name, description or photographer" defaultValue={q || undefined} />
          <FilterSelect
            name="kind"
            label="Photographs"
            allLabel="Site photographs"
            options={[
              { value: 'uploaded', label: 'Uploaded' },
              { value: 'built-in', label: 'Included with the shop' },
              { value: 'product', label: 'Product photographs' },
              { value: 'undescribed', label: 'Without a description' },
            ]}
            defaultValue={kind}
          />
        </FiltersBar>
        <p className={styles.count} aria-live="polite">
          {found.length === 1 ? '1 photograph' : `${found.length} photographs`}
          {filtered ? ' match.' : '.'}
        </p>
        {photos.length === 0 ? (
          <p className={styles.empty}>
            No photographs found. <Link href={PATH}>Clear search</Link>
          </p>
        ) : (
          <ul className={styles.grid} data-list="">
            {photos.map((photo, index) => {
              const used = photo.usedIn.length ? `Used in ${placesSentence(photo.usedIn)}.` : 'Not in use.'
              return (
                <li key={photo.src} className={styles.card}>
                  <div className={styles.frame}>
                    <Image src={photo.src} alt={photo.alt || ''} width={photo.width} height={photo.height} sizes={coverSizes('(min-width: 1440px) 290px, (min-width: 1080px) 22vw, (min-width: 768px) 30vw, 46vw', photo, 4 / 5)} quality={60} loading={index < 8 ? 'eager' : 'lazy'} className={styles.image} />
                  </div>
                  <h3 className={styles.name}>{photo.kind === 'product' ? photo.usedIn[0] ? <Link href={photo.usedIn[0].officeHref}>{photo.name}</Link> : photo.name : <Link href={photographHref(photo)}>{photo.name}</Link>}</h3>
                  <p className={styles.meta}>
                    {photo.kind === 'uploaded'
                      ? `Uploaded ${photo.createdAt ? formatStamp(photo.createdAt, now) : ''}${photo.uploadedBy ? ` by ${photo.uploadedBy}` : ''}.`
                      : photo.kind === 'product'
                        ? 'Changed on the product’s own page.'
                        : 'Included with the shop.'}
                  </p>
                  <p className={styles.meta}>{used}</p>
                  {photo.kind === 'uploaded' && !photo.alt ? <p className={styles.missing}>No description yet.</p> : null}
                </li>
              )
            })}
          </ul>
        )}
        {found.length > LIBRARY_PAGE ? <Pagination page={page} pageSize={LIBRARY_PAGE} total={found.length} path={PATH} params={params} noun={['photograph', 'photographs']} /> : null}
      </AdminSection>
    </>
  )
}
