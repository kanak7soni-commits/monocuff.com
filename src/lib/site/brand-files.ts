/**
 * The store's own logo and icon (Settings, Store details): what may be uploaded, for the upload
 * field, the route that takes the file and the server that checks it. Pure.
 */

/** The three files an owner may upload: a logo for light grounds, one for dark grounds, and the icon. */
export const BRAND_FILE_KINDS = ['logo', 'logoDark', 'icon'] as const
export type BrandFileKind = (typeof BRAND_FILE_KINDS)[number]

export function isBrandFileKind(value: unknown): value is BrandFileKind {
  return typeof value === 'string' && (BRAND_FILE_KINDS as readonly string[]).includes(value)
}

/** PNG and WebP keep a clear background; a JPEG has none. */
export const BRAND_FILE_TYPES = ['image/png', 'image/webp'] as const
export const BRAND_FILE_MAX_BYTES = 2 * 1024 * 1024
export const LOGO_MIN_WIDTH = 300
/** The widest a logo may be for its height: a longer one is a sliver in the header, too small to read. */
export const LOGO_MAX_RATIO = 10
export const ICON_MIN_SIZE = 512

/** Where the files are sent (a route handler: a Server Action takes no more than 1 MB). */
export const BRAND_UPLOAD_PATH = '/admin/settings/store/upload'

export const BRAND_FILE_TOO_LARGE = 'The file is larger than 2 MB. Please upload a smaller file.'
export const BRAND_FILE_WRONG_TYPE = 'Choose a PNG or WebP file.'
export const BRAND_FILE_SVG = 'SVG files cannot be used. Please save the picture as a PNG, at least 1,000 pixels wide, and upload that.'
export const BRAND_FILE_JPEG = 'A JPEG cannot have a transparent background. Please save the picture as a PNG or WebP and upload that.'

/** Why a file will not do, from what the browser says of it, or null; the server looks at the file itself. */
export function brandFileProblem(file: { type: string; name: string; size: number }): string | null {
  if (file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name)) return BRAND_FILE_SVG
  if (file.type === 'image/jpeg') return BRAND_FILE_JPEG
  if (!(BRAND_FILE_TYPES as readonly string[]).includes(file.type)) return BRAND_FILE_WRONG_TYPE
  if (file.size > BRAND_FILE_MAX_BYTES) return BRAND_FILE_TOO_LARGE
  return null
}
