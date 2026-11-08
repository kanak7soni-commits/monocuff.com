import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { getUploadedPhotograph } from '@/server/admin/site/media'
import { placesSentence } from '@/server/admin/site/usage'
import { AdminSection } from '@/ui/admin/AdminSection'
import { KeyValue } from '@/ui/admin/KeyValue'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { PhotographDetailsForm, RemovePhotograph } from '../PhotographForms'
import styles from '../photographs.module.css'

export const metadata: Metadata = { title: 'Photograph' }

/** /admin/site/photographs/<id>: an uploaded photograph, where it is used, its details, and removing it once unused. */
export default function PhotographPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Photograph params={params} />
    </Suspense>
  )
}

async function Photograph({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const staff = await requireStaff('content.view', `/admin/site/photographs/${encodeURIComponent(id)}`)
  const photoId = Number(id)
  if (!Number.isInteger(photoId) || photoId <= 0) notFound()
  const photo = await getUploadedPhotograph(photoId)
  if (!photo || photo.id == null) notFound()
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
              { label: 'Uploaded', value: `${photo.createdAt ? formatStamp(photo.createdAt) : ''}${photo.uploadedBy ? ` by ${photo.uploadedBy}` : ''}` },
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
                  'Not used anywhere yet.'
                ),
              },
            ]}
          />
        </div>
      </div>
      {canEdit ? (
        <>
          <AdminSection title="Details">
            <PhotographDetailsForm id={photo.id} name={photo.name} alt={photo.alt} credit={photo.credit} />
          </AdminSection>
          <AdminSection title="Remove from the library">
            {photo.usedIn.length ? (
              <p className={styles.meta}>It cannot be removed while it is used in {placesSentence(photo.usedIn)}. Choose another photograph there first.</p>
            ) : (
              <RemovePhotograph id={photo.id} name={photo.name} />
            )}
          </AdminSection>
        </>
      ) : (
        <AdminSection title="Details">
          <KeyValue items={[{ label: 'Description offered', value: photo.alt }]} />
          <p className={styles.meta}>Managers and owners can change the details or remove the photograph.</p>
        </AdminSection>
      )}
    </>
  )
}
