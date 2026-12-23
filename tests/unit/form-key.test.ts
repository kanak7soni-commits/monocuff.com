import { afterEach, describe, expect, it, vi } from 'vitest'
import { newFormKey } from '@/lib/form-key'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('newFormKey', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is a UUID of its own each time', () => {
    const keys = Array.from({ length: 50 }, newFormKey)
    for (const key of keys) expect(key).toMatch(UUID)
    expect(new Set(keys).size).toBe(50)
  })

  it('is made on a page without https too, where the browser has no randomUUID', () => {
    const { crypto } = globalThis
    vi.stubGlobal('crypto', { getRandomValues: <T extends ArrayBufferView>(into: T) => crypto.getRandomValues(into) })
    const keys = Array.from({ length: 50 }, newFormKey)
    for (const key of keys) expect(key).toMatch(UUID)
    expect(new Set(keys).size).toBe(50)
  })
})
