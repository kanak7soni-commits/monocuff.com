import 'server-only'

import { del, list, put } from '@vercel/blob'
import type { FileStorage } from './index'
import { isStorageKey } from './keys'

/**
 * Uploads in Vercel Blob, the object storage a Vercel project can connect (Storage, Blob). Used
 * when BLOB_READ_WRITE_TOKEN is set, which connecting the store does; a serverless host has no
 * disk that survives a deployment, so the local disk cannot be used there. Files are public
 * (product photographs) and keep the same keys as on the local disk; their URLs are on the store's
 * own host (<store>.public.blob.vercel-storage.com), which next.config.ts allows for images.
 */
export class VercelBlobStorage implements FileStorage {
  constructor(private readonly token = process.env.BLOB_READ_WRITE_TOKEN) {}

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<{ url: string }> {
    if (!isStorageKey(key)) throw new RangeError(`Not a storage key: ${key}`)
    const blob = await put(key, Buffer.from(bytes), {
      access: 'public',
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60 * 60 * 24 * 365,
      token: this.token,
    })
    return { url: blob.url }
  }

  async read(key: string): Promise<Uint8Array | null> {
    if (!isStorageKey(key)) return null
    const { blobs } = await list({ prefix: key, limit: 1, token: this.token })
    const blob = blobs.find((b) => b.pathname === key)
    if (!blob) return null
    const response = await fetch(blob.url)
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
  }

  async remove(key: string): Promise<void> {
    if (!isStorageKey(key)) return
    const { blobs } = await list({ prefix: key, limit: 1, token: this.token })
    const blob = blobs.find((b) => b.pathname === key)
    if (blob) await del(blob.url, { token: this.token })
  }
}
