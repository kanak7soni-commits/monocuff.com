import { AsyncLocalStorage } from 'node:async_hooks'
import { vi } from 'vitest'

/** A stand-in for the browser's cookie jar, shared by next/headers within a test. */
export const jar = new Map<string, string>()

/** The options each cookie was last set with (httpOnly, secure, sameSite…), by name, for the jar in use. */
export const cookieOptions = new Map<string, Record<string, unknown>>()

/** The request's headers (X-Forwarded-For, say), as next/headers returns them; empty unless a test sets them. */
export const requestHeaders = new Map<string, string>()

/** A browser of its own: requests made inside `asBrowser` use its cookie jar instead of `jar`. */
export interface Browser {
  jar: Map<string, string>
  headers: Map<string, string>
}

const current = new AsyncLocalStorage<Browser>()

/** A fresh browser (empty cookie jar), optionally with request headers such as X-Real-IP. */
export function newBrowser(headers: Record<string, string> = {}): Browser {
  return { jar: new Map(), headers: new Map(Object.entries(headers)) }
}

/**
 * Runs `fn` as `browser`, so several shoppers can act at the same moment (each request reads its
 * own cookies, as it would in Next.js). Outside it, requests use the shared `jar`.
 */
export function asBrowser<T>(browser: Browser, fn: () => Promise<T>): Promise<T> {
  return current.run(browser, fn)
}

vi.mock('next/headers', () => {
  const cookieJar = () => current.getStore()?.jar ?? jar
  return {
    headers: async () => new Headers([...(current.getStore()?.headers ?? requestHeaders)]),
    cookies: async () => ({
      get: (name: string) => (cookieJar().has(name) ? { name, value: cookieJar().get(name)! } : undefined),
      set: (name: string, value: string, options: Record<string, unknown> = {}) => {
        cookieJar().set(name, value)
        cookieOptions.set(name, options)
      },
      delete: (name: string) => void cookieJar().delete(name),
      has: (name: string) => cookieJar().has(name),
      getAll: () => [...cookieJar()].map(([name, value]) => ({ name, value })),
    }),
  }
})

// A page drawn in a test is drawn for a visit: what waits for one goes on at once.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))

vi.mock('next/cache', () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  revalidateTag: () => {},
  revalidatePath: () => {},
  updateTag: () => {},
  refresh: () => {},
  io: async () => {},
}))
