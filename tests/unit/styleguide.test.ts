/**
 * The internal style guide (/styleguide) is a development aid: it must never be served or indexed
 * in production.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import StyleguidePage, { metadata } from '@/app/(internal)/styleguide/page'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('style guide', () => {
  it('is not found in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    let thrown: unknown
    try {
      StyleguidePage()
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(Error)
    // notFound() throws the 404 fallback error that Next.js turns into the not-found page.
    expect((thrown as { digest?: string }).digest).toMatch(/404/)
  })

  it('renders in development', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(() => StyleguidePage()).not.toThrow()
  })

  it('is titled "Components" and kept out of search results', () => {
    expect(metadata.title).toEqual({ absolute: 'Components' })
    expect(metadata.robots).toMatchObject({ index: false })
  })
})
