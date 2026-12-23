/** Storage keys and the public path uploads are served under. Pure, so the serving route can share them. */

/** Keys are lower-case path segments of letters, digits and hyphens, ending in a file name with an extension. */
export const STORAGE_KEY = /^(?:[a-z0-9][a-z0-9-]{0,62}\/){1,4}[a-z0-9][a-z0-9-]{0,62}\.(?:jpg|png|webp)$/

export function isStorageKey(key: string): boolean {
  return STORAGE_KEY.test(key) && !key.includes('..')
}

/** The public path the uploads are served under: /uploads/<key>. */
export const UPLOADS_PATH = '/uploads'
