import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { param, type SearchParamsRecord } from '@/lib/admin-query'
import { rowIdIn } from '@/lib/ids'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { getBuiltInPhotograph, getUploadedPhotograph, replaceable } from '@/server/admin/site/media'
import { placesSentence } from '@/server/admin/site/usage'
import { AdminSection } from '@/ui/admin/AdminSection'
import { KeyValue } from '@/ui/admin/KeyValue'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { PhotographDetailsForm, RemovePhotograph, ReplacePhotograph } from '../PhotographForms'
import styles from '../photographs.module.css'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return titleOf('photograph', (await params).id, 'Photograph', (name) => `${name}, photograph`)
}

/**
 * /admin/site/photographs/<id>: an uploaded photograph, where it is used, putting another in its
 * place, its details, and removing it once unused. /admin/site/photographs/included?photo=<address>:
 * one that came with the shop, which can be replaced but not edited or removed.
 */
export default function PhotographPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParamsRecord> }) {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Photograph params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function Photograph({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParamsRecord> }) {
  const { id } = await params
  const staff = await requireStaff('content.view', `/admin/site/photographs/${encodeURIComponent(id)}`)
  const photoId = rowIdIn(id)
  if (photoId === null && id !== 'included') notFound()
  const photo = photoId !== null ? await getUploadedPhotograph(photoId) : await getBuiltInPhotograph(param(await searchParams, 'photo') ?? '')
  if (!photo) notFound()
  const places = replaceable(photo.usedIn)
  const canEdit = can(staff.role, 'content.edit')
  return (
    <>
      <SiteScreenHeader
        section="site-photographs"
        title={photo.name}
        trail={[{ label: 'Photographs', href: '/admin/site/photographs' }, { label: photo.name }]}
        shopHref={null}
        noLastChange
      />
      <div className={styles.photoLayout}>
        <div className={styles.large}>
          <Image src={photo.src} alt={photo.alt} width={photo.width} height={photo.height} sizes="(min-width: 1080px) 480px, 92vw" quality={75} priority className={styles.image} />
        </div>
        <div>
          <KeyValue
            items={[
              // Proportional figures: tabular ones widen the thousands comma ("1 , 600"); .num is for digit-only spans.
              { label: 'Size', value: `${photo.width.toLocaleString('en-IN')} × ${photo.height.toLocaleString('en-IN')} pixels` },
              { label: 'Uploaded', value: photo.id === null ? 'Included with the shop' : `${photo.createdAt ? formatStamp(photo.createdAt) : ''}${photo.uploadedBy ? ` by ${photo.uploadedBy}` : ''}` },
              { label: 'Photograph by', value: photo.credit },
              {
                label: 'Used in',
                value: photo.usedIn.length ? (
                  <ul className={styles.places}>
                    {photo.usedIn.map((place) => (
                      <li key={`${place.officeHref}-${place.label}`}>
                        <Link href={place.officeHref}>{place.label}</Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  'Not in use.'
                ),
              },
            ]}
          />
        </div>
      </div>
      {canEdit ? (
        <>
          {places.length ? (
            <AdminSection title="Replace photograph" description="Shows another photograph everywhere this one is used on the site.">
              <ReplacePhotograph src={photo.src} name={photo.name} places={placesSentence(places)} />
            </AdminSection>
          ) : null}
        </>
      ) : null}
      {canEdit && photo.id !== null ? (
        <>
          <AdminSection title="Details">
            <PhotographDetailsForm id={photo.id} name={photo.name} alt={photo.alt} credit={photo.credit} />
          </AdminSection>
          <AdminSection title="Remove photograph">
            {photo.usedIn.length ? (
              <p className={styles.meta}>This photograph cannot be removed while it is used in {placesSentence(photo.usedIn)}. Choose another photograph there first.</p>
            ) : (
              <RemovePhotograph id={photo.id} name={photo.name} />
            )}
          </AdminSection>
        </>
      ) : (
        <AdminSection title="Details">
          <KeyValue items={[{ label: 'Description', value: photo.alt }]} />
          <p className={styles.meta}>{canEdit ? 'This photograph came with the shop, so its details cannot be edited.' : 'Only managers and owners can edit or remove photographs.'}</p>
        </AdminSection>
      )}
    </>
  )
}
