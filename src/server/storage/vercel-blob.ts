import 'server-only'

import { del, list, put } from '@vercel/blob'
import type { blobStore } from '@/lib/hosting'
import type { FileStorage } from './index'
import { isStorageKey } from './keys'

/**
 * Uploads in Vercel Blob, the object storage a Vercel project can connect (Storage, Blob). Used once a
 * store is connected (src/lib/hosting.ts, `blobStore`); a serverless host has no disk that survives a
 * deployment, so the local disk cannot be used there. The store must have been created with public
 * access: files are photographs shown to everyone, and keep the same keys as on the local disk; their
 * URLs are on the store's own host (<store>.public.blob.vercel-storage.com), which next.config.ts allows
 * for images.
 */
export class VercelBlobStorage implements FileStorage {
  /** `store` is the token, or the store's id, that signs the shop in. */
  constructor(private readonly store: NonNullable<ReturnType<typeof blobStore>>) {}

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<{ url: string }> {
    if (!isStorageKey(key)) throw new RangeError(`Not a storage key: ${key}`)
    const blob = await put(key, Buffer.from(bytes), {
      access: 'public',
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60 * 60 * 24 * 365,
      ...this.store,
    })
    return { url: blob.url }
  }

  async read(key: string): Promise<Uint8Array | null> {
    if (!isStorageKey(key)) return null
    const { blobs } = await list({ prefix: key, limit: 1, ...this.store })
    const blob = blobs.find((b) => b.pathname === key)
    if (!blob) return null
    const response = await fetch(blob.url)
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
  }

  async remove(key: string): Promise<void> {
    if (!isStorageKey(key)) return
    const { blobs } = await list({ prefix: key, limit: 1, ...this.store })
    const blob = blobs.find((b) => b.pathname === key)
    if (blob) await del(blob.url, this.store)
  }
}
