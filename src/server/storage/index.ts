import 'server-only'

import { blobStore, photographStorage } from '@/lib/hosting'
import { LocalDiskStorage } from './local'
import { VercelBlobStorage } from './vercel-blob'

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
 * - `VercelBlobStorage` (./vercel-blob.ts) stores them in Vercel Blob. It is chosen automatically
 *   once a Blob store is connected to the Vercel project, since a serverless host keeps no disk
 *   between deployments; without one, nothing can be uploaded there (`storeFile` says so).
 *
 * - For other object storage (Amazon S3, Cloudflare R2, Google Cloud Storage): write a class with the same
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

/** The storage in use: Vercel Blob once a store is connected, else the local disk (see above). */
export function fileStorage(): FileStorage {
  if (!storage) {
    const store = blobStore()
    storage = store ? new VercelBlobStorage(store) : new LocalDiskStorage()
  }
  return storage
}

const NO_STORAGE = 'Photograph storage is not connected yet, so nothing can be uploaded. Ask a developer to connect a Blob store in the hosting settings, then deploy the shop again.'
const NOT_STORED = 'The file could not be saved. Please try again. If this continues, ask a developer to check the photograph storage.'

/** Stores an upload, or says why it cannot be stored in words for whoever is uploading; the cause goes to the log, for a developer. */
export async function storeFile(key: string, bytes: Uint8Array, contentType: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  if (photographStorage() === false) return { ok: false, message: NO_STORAGE }
  try {
    return { ok: true, ...(await fileStorage().put(key, bytes, contentType)) }
  } catch (error) {
    console.error('An uploaded file could not be stored.', error)
    return { ok: false, message: NOT_STORED }
  }
}
