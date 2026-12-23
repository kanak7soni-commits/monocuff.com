import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileSize, isHeic, SEND_BYTES, sendPhotograph, sendSize, sentAsItIs } from '@/lib/photo-file'

describe('a photograph on its way to the office', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is sent as it is when the shop saves its type, it is under 4 MB and no wider than 2,400 pixels', () => {
    expect(sentAsItIs({ type: 'image/jpeg', size: 900_000 }, 2000)).toBe(true)
    expect(sentAsItIs({ type: 'image/jpeg', size: SEND_BYTES }, 2000)).toBe(false)
    expect(sentAsItIs({ type: 'image/webp', size: 900_000 }, 4000)).toBe(false)
    // An iPhone's own type is made a JPEG first.
    expect(sentAsItIs({ type: 'image/heic', size: 900_000 }, 2000)).toBe(false)
  })

  it('knows an iPhone’s own format, by its name when the browser gives it no type', () => {
    expect(isHeic({ type: 'image/heic', name: 'IMG_1' })).toBe(true)
    expect(isHeic({ type: '', name: 'IMG_2034.HEIC' })).toBe(true)
    expect(isHeic({ type: 'image/jpeg', name: 'heic-shirt.jpg' })).toBe(false)
  })

  it('is made 2,400 pixels wide in its own proportions, and never enlarged', () => {
    expect(sendSize({ width: 6000, height: 9000 })).toEqual({ width: 2400, height: 3600 })
    expect(sendSize({ width: 1200, height: 1801 })).toEqual({ width: 1200, height: 1801 })
  })

  it('names sizes as people read them', () => {
    expect(fileSize(380 * 1024)).toBe('380 KB')
    expect(fileSize(4.25 * 1024 * 1024)).toBe('4.3 MB')
  })

  it('says why it could not be uploaded, whatever answered', async () => {
    const answers = (response: Response | Error) => vi.stubGlobal('fetch', vi.fn(async () => (response instanceof Error ? Promise.reject(response) : response)))
    const send = () => sendPhotograph('/admin/products/a/photographs', new FormData())
    answers(new Response(JSON.stringify({ ok: true, message: 'Main photograph added.' })))
    expect(await send()).toEqual({ ok: true, message: 'Main photograph added.' })
    // A host that refuses the request before the shop reads it answers with a page of its own.
    answers(new Response('Request Entity Too Large', { status: 413 }))
    expect(await send()).toMatchObject({ ok: false, message: 'This photograph is too large to upload. Please choose a photograph of 4 MB or less.' })
    answers(new Response('<html>', { status: 403 }))
    expect(await send()).toMatchObject({ ok: false, message: expect.stringContaining('sign in') })
    answers(new Response('<html>', { status: 502 }))
    expect(await send()).toMatchObject({ ok: false, message: expect.stringContaining('502') })
    answers(new TypeError('Failed to fetch'))
    expect(await send()).toMatchObject({ ok: false, message: expect.stringContaining('check your connection') })
  })
})
