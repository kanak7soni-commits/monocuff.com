'use client'

import Image from 'next/image'
import { SHARE_SIZE } from '@/lib/metadata'
import type { SharePicture } from '@/lib/site/settings'
import { fileFrom, fileText } from '@/lib/site/settings-forms'
import { CropPicker } from '@/ui/admin/CropPicker'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { useSetting } from '../_form/SettingsForm'
import styles from './store.module.css'

const FRAMES = [{ label: 'Shared link', aspect: SHARE_SIZE.width / SHARE_SIZE.height }]

/**
 * The picture for links to pages without one of their own: a photograph of the library with the
 * point kept in view, cropped to a shared link's shape when the settings are saved
 * (src/server/admin/site/share-picture.ts); without one, the drawn picture.
 */
export function SharePictureField({ canUpload }: { canUpload: boolean }) {
  const field = useSetting('sharePicture')
  // The file is the server's to make; the form holds the choice.
  const picture = fileFrom(field.value) as Partial<SharePicture> | null
  const error = (part: string) => field.errors[`sharePicture.${part}`]
  return (
    <div className={styles.file}>
      {picture ? null : (
        <figure className={styles.standard}>
          <Image src="/images/brand/share.png" alt="The standard picture: the wordmark above the words Menswear, made in India" {...SHARE_SIZE} sizes="320px" quality={75} className={styles.standardPicture} />
          <figcaption className={styles.caption}>The standard picture, shown until you choose a photograph.</figcaption>
        </figure>
      )}
      <PhotoPicker
        legend="Photograph"
        name="sharePicture"
        value={picture?.src ? { src: picture.src, width: picture.width, height: picture.height, alt: picture.alt ?? '' } : null}
        onChange={(next) => field.set(fileText(next ? { ...next, crop: next.src === picture?.src ? picture.crop : undefined } : null))}
        errors={{ src: error('src') ?? field.errors.sharePicture, alt: error('alt') }}
        canUpload={canUpload}
        optional
      />
      {picture?.src ? (
        <CropPicker legend="Crop" photo={{ src: picture.src, width: picture.width, height: picture.height }} value={picture.crop} onChange={(crop) => field.set(fileText({ ...picture, crop }))} frames={FRAMES} error={error('crop')} />
      ) : null}
      <input type="hidden" name="sharePicture" value={field.value} />
    </div>
  )
}
