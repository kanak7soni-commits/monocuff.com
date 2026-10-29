import { vi } from 'vitest'

/** A stand-in for the browser's cookie jar, shared by next/headers within a test. */
export const jar = new Map<string, string>()

/** The request's headers (X-Forwarded-For, say), as next/headers returns them; empty unless a test sets them. */
export const requestHeaders = new Map<string, string>()

vi.mock('next/headers', () => ({
  headers: async () => new Headers([...requestHeaders]),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
    has: (name: string) => jar.has(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  }),
}))

vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  revalidateTag: () => {},
  updateTag: () => {},
  refresh: () => {},
}))
