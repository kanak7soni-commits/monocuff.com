import 'server-only'

import { randomUUID } from 'node:crypto'
import sharp, { type Sharp } from 'sharp'
import { sniffImageType } from '@/lib/admin-products'
import { paletteOf } from '@/lib/site/appearance'
import {
  BRAND_FILE_JPEG,
  BRAND_FILE_MAX_BYTES,
  BRAND_FILE_SVG,
  BRAND_FILE_TOO_LARGE,
  BRAND_FILE_WRONG_TYPE,
  ICON_MIN_SIZE,
  LOGO_MAX_RATIO,
  LOGO_MIN_WIDTH,
  type BrandFileKind,
} from '@/lib/site/brand-files'
import { contrastRatio } from '@/lib/site/contrast'
import type { StoreIcon, StoreLogo } from '@/lib/site/settings'
import { getDyeBook } from '../../site/dye-book'
import { readStoredSettings } from '../../site/stored'
import { storeFile } from '../../storage'

/*
 * The store's own logo and icon (Settings, Store details), checked by their bytes and stored
 * through the file storage. A logo is kept as it was uploaded, PNG or WebP with its clear
 * background; only empty margins around it are cut off, without loss, so it takes the room the
 * wordmark has, and what the file tells of its making (a place, a camera, a name) is left out, as
 * it is of a photograph. An icon is one square picture, from which the sizes browsers and phones ask for are
 * made. Uploading changes nothing in the shop: the addresses returned are saved with the rest of
 * the settings (owners; src/app/(admin)/…/settings/store/upload checks the role).
 */

export type BrandFile = { ok: true; value: StoreLogo | StoreIcon; note: string | null } | { ok: false; message: string }

const refuse = (message: string) => ({ ok: false as const, message })
const MOST_PIXELS = 50_000_000
const LIMITS = { limitInputPixels: MOST_PIXELS, failOn: 'error' } as const

interface Checked {
  bytes: Uint8Array
  type: 'image/png' | 'image/webp'
  width: number
  height: number
  hasAlpha: boolean
  /** The file tells of its making: where, when, by whom, with what. */
  tells: boolean
}

/** The file as an image that can be a logo or icon, or why it cannot. */
async function checkFile(bytes: Uint8Array): Promise<{ ok: true; file: Checked } | { ok: false; message: string }> {
  if (bytes.byteLength > BRAND_FILE_MAX_BYTES) return refuse(BRAND_FILE_TOO_LARGE)
  const type = sniffImageType(bytes)
  if (!type) return refuse(/<svg[\s>]/i.test(Buffer.from(bytes.subarray(0, 4096)).toString('utf8')) ? BRAND_FILE_SVG : BRAND_FILE_WRONG_TYPE)
  if (type === 'image/jpeg') return refuse(BRAND_FILE_JPEG)
  try {
    // Its size is read from its first bytes, without the limit, so a picture too large is told apart from one that is damaged.
    const { width, height, pages, hasAlpha, exif, xmp, iptc, comments } = await sharp(bytes, { ...LIMITS, limitInputPixels: false }).metadata()
    if ((pages ?? 1) > 1) return refuse('The picture is animated. Please upload a still picture.')
    if (width * height > MOST_PIXELS) return refuse(`The picture is ${width.toLocaleString('en-IN')} by ${height.toLocaleString('en-IN')} pixels. Please upload a smaller one.`)
    // Read whole, so a file cut short is refused here rather than shown broken in the shop.
    await sharp(bytes, LIMITS).stats()
    return { ok: true, file: { bytes, type, width, height, hasAlpha, tells: Boolean(exif || xmp || iptc || comments?.length) } }
  } catch {
    return refuse('The file could not be read. Please save it as a PNG again and upload that.')
  }
}

/** The part of a picture that is not clear, or null when all of it is. */
async function drawnArea(bytes: Uint8Array): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const { data, info } = await sharp(bytes, LIMITS).ensureAlpha().extractChannel('alpha').raw().toBuffer({ resolveWithObject: true })
  let [left, top, right, bottom] = [info.width, info.height, -1, -1]
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * info.channels]! < 8) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 }
}

const store = (name: string, bytes: Uint8Array, type: Checked['type']) => storeFile(`brand/${name}.${type === 'image/webp' ? 'webp' : 'png'}`, bytes, type)

/**
 * Whether the drawn part of a picture is hard to see on the shop's own background for it: the page's
 * for the logo, the footer's for the one on dark backgrounds, as Settings, Appearance has them now.
 * Its colour is the average of what is drawn, so a mark of one colour is judged by it, and one of
 * several by the whole.
 */
async function faint(kind: 'logo' | 'logoDark', bytes: Uint8Array): Promise<boolean> {
  const book = getDyeBook()
  if (!book) return false
  const { data, info } = await sharp(bytes, LIMITS).ensureAlpha().toColourspace('srgb').resize(200, 200, { fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true })
  const sum = [0, 0, 0]
  let weight = 0
  for (let at = 0; at < data.length; at += info.channels) {
    const alpha = data[at + 3]!
    if (alpha < 128) continue
    weight += alpha
    for (const channel of [0, 1, 2]) sum[channel]! += data[at + channel]! * alpha
  }
  if (!weight) return false
  const colour = `#${sum.map((total) => Math.round(total / weight).toString(16).padStart(2, '0')).join('')}`
  const palette = paletteOf((await readStoredSettings()).appearance, book)
  return contrastRatio(colour, palette[book.roles[kind === 'logo' ? '--ground' : '--inverse']!]) < 3
}

async function logo(kind: 'logo' | 'logoDark', { bytes, type, width, height, hasAlpha, tells }: Checked): Promise<BrandFile> {
  const drawn = await drawnArea(bytes)
  if (!drawn) return refuse('The picture is blank. Please upload a file that shows the logo.')
  if (drawn.width < LOGO_MIN_WIDTH) {
    return refuse(`The logo is ${drawn.width} pixels wide${drawn.width < width ? ' without its empty margins' : ''}. Please upload one at least ${LOGO_MIN_WIDTH} pixels wide.`)
  }
  if (drawn.height > drawn.width * 2) return refuse('The logo is too tall for the header. Please upload one that is wider than it is tall, or square.')
  if (drawn.width > drawn.height * LOGO_MAX_RATIO) return refuse(`The logo is too wide for the header. Please upload one no more than ${LOGO_MAX_RATIO} times as wide as it is tall.`)
  const whole = drawn.width === width && drawn.height === height
  const cut = whole && !tells ? bytes : await sharp(bytes, LIMITS).extract(drawn).toFormat(type === 'image/webp' ? 'webp' : 'png', type === 'image/webp' ? { lossless: true } : { compressionLevel: 9 }).toBuffer()
  const stored = await store(`logo-${randomUUID()}`, cut, type)
  if (!stored.ok) return stored
  const clear = hasAlpha && !(await sharp(bytes, LIMITS).stats()).isOpaque
  return {
    ok: true,
    value: { src: stored.url, width: drawn.width, height: drawn.height },
    note: !clear
      ? 'This picture does not have a transparent background, so a box will show around the logo.'
      : (await faint(kind, cut))
        ? `The logo is hard to see on the ${kind === 'logo' ? 'page background' : 'footer’s dark background'}. Please check the preview, and upload a ${kind === 'logo' ? 'darker' : 'lighter'} version if needed.`
        : null,
  }
}

async function icon({ bytes, width, height }: Checked): Promise<BrandFile> {
  if (width !== height) return refuse(`The picture is ${width} by ${height} pixels. Please upload a square one.`)
  if (width < ICON_MIN_SIZE) return refuse(`The picture is ${width} pixels wide. Please upload one at least ${ICON_MIN_SIZE} by ${ICON_MIN_SIZE} pixels.`)
  if (!(await drawnArea(bytes))) return refuse('The picture is blank. Please upload a file that shows the icon.')
  // Phones put an icon on a ground of their own unless it has one: the picture's, or white where it is clear.
  const [r, g, b, alpha] = await sharp(bytes, LIMITS).ensureAlpha().extract({ left: 0, top: 0, width: 1, height: 1 }).toColourspace('srgb').raw().toBuffer()
  const ground = alpha === 255 ? { r: r!, g: g!, b: b! } : { r: 255, g: 255, b: 255 }
  const sized = (size: number) => sharp(bytes, LIMITS).resize(size, size)
  const png = (picture: Sharp) => picture.png({ compressionLevel: 9 }).toBuffer()
  // A launcher crops a maskable icon to a circle or a rounded shape: the picture keeps to the middle 80%.
  const margin = Math.round(ICON_MIN_SIZE * 0.1)
  const files = {
    src: await png(sized(ICON_MIN_SIZE)),
    tab: await png(sized(48)),
    apple: await png(sized(180).flatten({ background: ground })),
    medium: await png(sized(192)),
    maskable: await png(sized(ICON_MIN_SIZE - 2 * margin).flatten({ background: ground }).extend({ top: margin, bottom: margin, left: margin, right: margin, background: ground })),
  }
  const id = randomUUID()
  const names = { src: '512', tab: '48', apple: '180', medium: '192', maskable: 'maskable' } as const
  const stored = await Promise.all(Object.entries(files).map(async ([key, data]) => ({ key, ...(await store(`icon-${id}-${names[key as keyof typeof names]}`, data, 'image/png')) })))
  const value: Record<string, string> = {}
  for (const file of stored) {
    if (!file.ok) return refuse(file.message)
    value[file.key] = file.url
  }
  return { ok: true, value: value as unknown as StoreIcon, note: null }
}

/** Checks and stores a logo or an icon: its value for the settings, with a note when it will show with a box around it or be hard to see; or why not. */
export async function storeBrandFile(kind: BrandFileKind, bytes: Uint8Array): Promise<BrandFile> {
  const checked = await checkFile(bytes)
  if (!checked.ok) return checked
  return kind === 'icon' ? icon(checked.file) : logo(kind, checked.file)
}
