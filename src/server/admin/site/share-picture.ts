import 'server-only'

import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { IMAGE_QUALITY } from '@/lib/admin-products'
import { absoluteUrl, SHARE_SIZE } from '@/lib/metadata'
import { sharePictureSchema, type SharePicture } from '@/lib/site/settings'
import { fileStorage, storeFile, UPLOADS_PATH } from '../../storage'
import { readStoredSettings } from '../../site/stored'

/*
 * The picture for shared links (Settings, Store details): a photograph of the library cropped to
 * 1200 by 630 around the point the owner chose, made into a file of its own when the settings are
 * saved, since WhatsApp, Facebook and the others show the file as it is.
 */

const CHOICE = sharePictureSchema.omit({ file: true })

/** The photograph's bytes: an upload from the storage, a built-in one from the shop's own files. */
async function photographBytes(src: string): Promise<Uint8Array | null> {
  if (src.startsWith(`${UPLOADS_PATH}/`)) return fileStorage().read(src.slice(UPLOADS_PATH.length + 1))
  if (src.startsWith('/')) {
    // Read at run time, never traced into the build; a host that keeps public files elsewhere (Vercel) answers at their address.
    const local = await readFile(join(/*turbopackIgnore: true*/ process.cwd(), 'public', src)).catch(() => null)
    if (local) return local
  }
  const response = await fetch(absoluteUrl(src), { signal: AbortSignal.timeout(20_000) })
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
}

/** 1200 by 630 of the photograph, keeping the chosen point in view as the preview does ("50% 60%"). */
export async function croppedForSharing(bytes: Uint8Array, crop = '50% 50%'): Promise<Buffer> {
  const [x = 50, y = 50] = crop.split(' ').map((part) => Math.min(100, Number.parseInt(part, 10)))
  // Turned upright and made just large enough to cover the frame, then the frame cut out of it.
  const { data, info } = await sharp(bytes, { limitInputPixels: 120_000_000, failOn: 'error' })
    .autoOrient()
    .resize({ ...SHARE_SIZE, fit: 'outside' })
    .flatten({ background: '#ffffff' })
    .png({ compressionLevel: 0 })
    .toBuffer({ resolveWithObject: true })
  return sharp(data)
    .extract({ left: Math.round(((info.width - SHARE_SIZE.width) * x) / 100), top: Math.round(((info.height - SHARE_SIZE.height) * y) / 100), ...SHARE_SIZE })
    .jpeg({ quality: IMAGE_QUALITY, mozjpeg: true })
    .toBuffer()
}

/**
 * Store details as they were sent, with the shared picture's file filled in: the stored one while
 * the photograph and its crop are the same, a new one otherwise. A file sent by the form is never
 * taken. A choice that cannot be saved is left as it is for the schema to refuse.
 */
export async function withSharePicture(value: unknown): Promise<{ ok: true; value: unknown } | { ok: false; message: string; fieldErrors: Record<string, string> }> {
  const sent = (value as { sharePicture?: unknown }).sharePicture
  if (!sent) return { ok: true, value }
  const choice = CHOICE.safeParse(sent)
  const filled = (sharePicture: unknown) => ({ ok: true as const, value: { ...(value as object), sharePicture } })
  if (!choice.success) return filled({ ...(sent as object), file: (sent as Partial<SharePicture>).src })
  const { sharePicture: stored } = (await readStoredSettings()).store
  if (stored && stored.src === choice.data.src && stored.crop === choice.data.crop) return filled({ ...choice.data, file: stored.file })
  const problem = (message: string) => ({ ok: false as const, message, fieldErrors: { 'sharePicture.src': message } })
  let picture: Buffer
  try {
    const bytes = await photographBytes(choice.data.src)
    if (!bytes) throw new Error('no such photograph')
    picture = await croppedForSharing(bytes, choice.data.crop)
  } catch (error) {
    console.error('The picture for shared links could not be made.', error)
    return problem('This photograph could not be read. Please choose another one, or upload it again.')
  }
  const saved = await storeFile(`brand/share-${randomUUID()}.jpg`, picture, 'image/jpeg')
  return saved.ok ? filled({ ...choice.data, file: saved.url }) : problem(saved.message)
}
