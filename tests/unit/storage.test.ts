import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Where uploads go (src/server/storage): the Blob store connected on Vercel, else the disk; and what an upload says when there is no place for it. */

const blob = vi.hoisted(() => ({ put: vi.fn(), list: vi.fn(), del: vi.fn() }))
vi.mock('@vercel/blob', () => blob)

const KEY = 'products/12/0b0f2c1e.jpg'
const URL_OF = (key: string) => `https://abc123.public.blob.vercel-storage.com/${key}`
const BYTES = new Uint8Array([0xff, 0xd8, 0xff])
const NOT_SAVED = 'The file could not be saved. Please try again. If this continues, ask a developer to check the photograph storage.'

/** The storage as a host with these variables has it. */
async function storageWith(variables: Record<string, string>) {
  for (const name of ['VERCEL', 'BLOB_STORE_ID', 'BLOB_READ_WRITE_TOKEN']) vi.stubEnv(name, variables[name] ?? '')
  vi.resetModules()
  return import('@/server/storage')
}

let logged: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  blob.put.mockReset().mockImplementation(async (key: string) => ({ url: URL_OF(key) }))
  blob.list.mockReset().mockImplementation(async ({ prefix }: { prefix: string }) => ({ blobs: [{ pathname: prefix, url: URL_OF(prefix) }] }))
  blob.del.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('uploads on Vercel', () => {
  it('go to the store connected to the project under their own name, signed in with its id, as Vercel now sets it, or with its token', async () => {
    const connected = await storageWith({ VERCEL: '1', BLOB_STORE_ID: 'store_abc123' })
    expect(await connected.storeFile(KEY, BYTES, 'image/jpeg')).toEqual({ ok: true, url: URL_OF(KEY) })
    expect(blob.put).toHaveBeenLastCalledWith(KEY, Buffer.from(BYTES), expect.objectContaining({ access: 'public', contentType: 'image/jpeg', addRandomSuffix: false, allowOverwrite: true, storeId: 'store_abc123' }))

    const withToken = await storageWith({ VERCEL: '1', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_abc123_secret' })
    await withToken.storeFile(KEY, BYTES, 'image/jpeg')
    expect(blob.put).toHaveBeenLastCalledWith(KEY, expect.anything(), expect.objectContaining({ token: 'vercel_blob_rw_abc123_secret' }))
  })

  it('are read back and removed from the same store, and only when they are there', async () => {
    const storage = (await storageWith({ VERCEL: '1', BLOB_STORE_ID: 'store_abc123' })).fileStorage()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(BYTES)))
    expect(await storage.read(KEY)).toEqual(BYTES)
    expect(fetch).toHaveBeenCalledWith(URL_OF(KEY), expect.anything())
    expect(blob.list).toHaveBeenLastCalledWith(expect.objectContaining({ prefix: KEY, storeId: 'store_abc123' }))
    await storage.remove(KEY)
    expect(blob.del).toHaveBeenLastCalledWith(URL_OF(KEY), expect.objectContaining({ storeId: 'store_abc123' }))

    // Another file whose name begins the same is not this one.
    blob.list.mockResolvedValue({ blobs: [{ pathname: `${KEY}.jpg`, url: URL_OF(`${KEY}.jpg`) }] })
    blob.del.mockClear()
    expect(await storage.read(KEY)).toBeNull()
    await storage.remove(KEY)
    expect(blob.del).not.toHaveBeenCalled()
  })

  it('are refused with what to do while no store is connected', async () => {
    const { storeFile } = await storageWith({ VERCEL: '1' })
    expect(await storeFile(KEY, BYTES, 'image/jpeg')).toEqual({
      ok: false,
      message: 'Photograph storage is not connected yet, so nothing can be uploaded. Ask a developer to connect a Blob store in the hosting settings, then deploy the shop again.',
    })
    expect(blob.put).not.toHaveBeenCalled()
  })

  it('say that a file could not be saved when the store refuses it, with the cause in the log', async () => {
    const { storeFile } = await storageWith({ VERCEL: '1', BLOB_STORE_ID: 'store_abc123' })
    const cause = new Error('Cannot use public access on a private store.')
    blob.put.mockRejectedValueOnce(cause)
    expect(await storeFile(KEY, BYTES, 'image/jpeg')).toEqual({ ok: false, message: NOT_SAVED })
    expect(logged).toHaveBeenCalledWith(expect.any(String), cause)
  })

  it('say the same within 20 seconds when the store does not answer, and nothing is stored afterwards', async () => {
    vi.useFakeTimers()
    const { storeFile } = await storageWith({ VERCEL: '1', BLOB_STORE_ID: 'store_abc123' })
    let signal: AbortSignal | undefined
    blob.put.mockImplementation((_key: string, _bytes: Buffer, options: { abortSignal: AbortSignal }) => {
      signal = options.abortSignal
      return new Promise(() => {})
    })
    const answer = storeFile(KEY, BYTES, 'image/jpeg')
    await vi.advanceTimersByTimeAsync(19_000)
    expect(signal!.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await answer).toEqual({ ok: false, message: NOT_SAVED })
    expect(signal!.aborted).toBe(true)
    // An answer in time leaves nothing waiting.
    blob.put.mockImplementation(async (key: string) => ({ url: URL_OF(key) }))
    await storeFile(KEY, BYTES, 'image/jpeg')
    expect(vi.getTimerCount()).toBe(0)
  })
})
