import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Where uploads go (src/server/storage): the Blob store connected on Vercel, else the disk; and what an upload says when there is no place for it. */

const blob = vi.hoisted(() => ({
  put: vi.fn(async (key: string) => ({ url: `https://abc123.public.blob.vercel-storage.com/${key}` })),
  list: vi.fn(async ({ prefix }: { prefix: string }) => ({ blobs: [{ pathname: prefix, url: `https://abc123.public.blob.vercel-storage.com/${prefix}` }] })),
  del: vi.fn(async () => {}),
}))
vi.mock('@vercel/blob', () => blob)

const KEY = 'products/12/0b0f2c1e.jpg'
const BYTES = new Uint8Array([0xff, 0xd8, 0xff])

/** The storage as a host with these variables has it. */
async function storageWith(variables: Record<string, string>) {
  for (const name of ['VERCEL', 'BLOB_STORE_ID', 'BLOB_READ_WRITE_TOKEN']) vi.stubEnv(name, variables[name] ?? '')
  vi.resetModules()
  return import('@/server/storage')
}

let logged: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  blob.put.mockClear()
})

describe('uploads on Vercel', () => {
  it('go to the store connected to the project, signed in with its id as Vercel now sets it, or with its token', async () => {
    const connected = await storageWith({ VERCEL: '1', BLOB_STORE_ID: 'store_abc123' })
    expect(await connected.storeFile(KEY, BYTES, 'image/jpeg')).toEqual({ ok: true, url: `https://abc123.public.blob.vercel-storage.com/${KEY}` })
    expect(blob.put).toHaveBeenLastCalledWith(KEY, expect.anything(), expect.objectContaining({ access: 'public', contentType: 'image/jpeg', storeId: 'store_abc123' }))
    await connected.fileStorage().remove(KEY)
    expect(blob.del).toHaveBeenLastCalledWith(`https://abc123.public.blob.vercel-storage.com/${KEY}`, { storeId: 'store_abc123' })

    const withToken = await storageWith({ VERCEL: '1', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_abc123_secret' })
    await withToken.storeFile(KEY, BYTES, 'image/jpeg')
    expect(blob.put).toHaveBeenLastCalledWith(KEY, expect.anything(), expect.objectContaining({ token: 'vercel_blob_rw_abc123_secret' }))
  })

  it('are refused with what to do while no store is connected', async () => {
    const { storeFile } = await storageWith({ VERCEL: '1' })
    expect(await storeFile(KEY, BYTES, 'image/jpeg')).toEqual({
      ok: false,
      message: 'Photograph storage is not connected yet, so nothing can be uploaded. Ask a developer to connect a Blob store in the hosting settings.',
    })
    expect(blob.put).not.toHaveBeenCalled()
  })

  it('say that a file could not be saved when the store refuses it, with the cause in the log', async () => {
    const { storeFile } = await storageWith({ VERCEL: '1', BLOB_STORE_ID: 'store_abc123' })
    const cause = new Error('Cannot use public access on a private store.')
    blob.put.mockRejectedValueOnce(cause)
    expect(await storeFile(KEY, BYTES, 'image/jpeg')).toEqual({ ok: false, message: 'The file could not be saved. Please try again. If this continues, ask a developer to check the photograph storage.' })
    expect(logged).toHaveBeenCalledWith(expect.any(String), cause)
  })
})
