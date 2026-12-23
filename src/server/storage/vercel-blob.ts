import 'server-only'

import { del, list, put } from '@vercel/blob'
import type { blobStore } from '@/lib/hosting'
import type { FileStorage } from './index'
import { isStorageKey } from './keys'

/** How long the store may take over one upload, reading or removal. */
const PATIENCE_MS = 20_000

/**
 * What the store answers, or an error once PATIENCE_MS have passed. While the store is out of reach
 * @vercel/blob tries again for many minutes, and whoever is uploading would wait with no answer.
 */
async function inTime<T>(ask: (abortSignal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Ends the call too: nothing is stored after the person has been told that it was not.
      controller.abort()
      reject(new Error(`Vercel Blob did not answer within ${PATIENCE_MS / 1000} seconds.`))
    }, PATIENCE_MS)
  })
  try {
    return await Promise.race([ask(controller.signal), late])
  } finally {
    clearTimeout(timer)
  }
}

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
    const blob = await inTime((abortSignal) =>
      put(key, Buffer.from(bytes), {
        access: 'public',
        contentType,
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: 60 * 60 * 24 * 365,
        abortSignal,
        ...this.store,
      }),
    )
    return { url: blob.url }
  }

  async read(key: string): Promise<Uint8Array | null> {
    if (!isStorageKey(key)) return null
    return inTime(async (abortSignal) => {
      const url = await this.addressOf(key, abortSignal)
      if (!url) return null
      const response = await fetch(url, { signal: abortSignal })
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
    })
  }

  async remove(key: string): Promise<void> {
    if (!isStorageKey(key)) return
    await inTime(async (abortSignal) => {
      const url = await this.addressOf(key, abortSignal)
      if (url) await del(url, { abortSignal, ...this.store })
    })
  }

  private async addressOf(key: string, abortSignal: AbortSignal): Promise<string | undefined> {
    const { blobs } = await list({ prefix: key, limit: 1, abortSignal, ...this.store })
    return blobs.find((blob) => blob.pathname === key)?.url
  }
}
