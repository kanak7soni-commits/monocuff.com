import 'server-only'

import { LocalDiskStorage } from './local'

export { STORAGE_KEY, UPLOADS_PATH, isStorageKey } from './keys'

/**
 * Where uploaded files live (product photographs from the office). One small interface, so the
 * place can change without touching the code that uploads:
 *
 * - `LocalDiskStorage` (./local.ts) writes under public/uploads (or UPLOAD_DIR) and serves the
 *   files at /uploads/…, through Next.js's static files in development and through the route
 *   src/app/uploads/[...path]/route.ts once a production server is running (a production server
 *   only serves the public files that existed when it started). It suits one server with a
 *   persistent disk.
 *
 * - For production on more than one server, or on a host whose disk is wiped on deploy, swap in
 *   object storage (Amazon S3, Cloudflare R2, Google Cloud Storage): write a class with the same
 *   three methods that PUTs to the bucket and returns the bucket's (or CDN's) public URL from
 *   `put`, return it from `fileStorage()` below, and add the bucket's host to `images.remotePatterns`
 *   and to the Content-Security-Policy's img-src in next.config.ts. Keys stay the same, and the
 *   URLs already stored in product_images keep working as long as the old files stay where they are.
 *
 * Files are never deleted when a photograph is removed from a product: an order line keeps the
 * photograph it was sold with (order_lines.image_src), and the customer's order history shows it.
 */
export interface FileStorage {
  /** Stores `bytes` under `key` ("products/12/0b0f….jpg") and returns the URL to show it at. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<{ url: string }>
  /** The bytes stored under `key`, or null when there are none. */
  read(key: string): Promise<Uint8Array | null>
  /** Removes the file under `key`; nothing happens when there is none. */
  remove(key: string): Promise<void>
}

let storage: FileStorage | null = null

/** The storage in use (the local disk until object storage is configured; see above). */
export function fileStorage(): FileStorage {
  storage ??= new LocalDiskStorage()
  return storage
}
