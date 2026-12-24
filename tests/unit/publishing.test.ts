import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * A change saved in the office expires the shop's pages at once (src/server/admin/shop-cache.ts), and once more a
 * little later where the host keeps them: a page whose drawing began before the change may be stored just after it. On a
 * server of one's own it is written down after the answer, for the shop's other running copies and for the next start.
 */

const expired: string[] = []
const noted: string[][] = []
const later: (() => Promise<void>)[] = []
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidateTag: (tag: string, life: { expire: number }) => expired.push(`${tag} ${life.expire}`) }))
vi.mock('next/server', () => ({ after: (work: () => Promise<void>) => later.push(work) }))
vi.mock('@/server/expired-tags', () => ({ noteExpired: async (tags: string[]) => void noted.push(tags) }))

const { expireCatalogue, expireSiteContent, expireTags } = await import('@/server/admin/shop-cache')

beforeEach(() => {
  expired.length = later.length = noted.length = 0
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('a change saved in the office', () => {
  it('expires every page that shows it at once, each tag one time', () => {
    vi.stubEnv('VERCEL', '')
    expireSiteContent(['site:home', 'site:menus', 'site:home'])
    expireCatalogue()
    expect(expired).toEqual(['site:home 0', 'site:menus 0', 'catalog 0'])
  })

  it('is written down after the answer on a server of one’s own', async () => {
    vi.stubEnv('VERCEL', '')
    expireTags(['site:home', 'catalog', 'site:home'])
    expireTags([])
    expect(noted).toEqual([])
    expect(later).toHaveLength(1)
    await later[0]!()
    expect(noted).toEqual([['site:home', 'catalog']])
    expect(expired).toHaveLength(2)
  })

  it('does so once more after the answer where the host keeps the pages, when a page begun before it has been stored', async () => {
    vi.stubEnv('VERCEL', '1')
    expireTags(['site:home', 'catalog'])
    expireTags([])
    expect(expired).toEqual(['site:home 0', 'catalog 0'])
    expect(later).toHaveLength(1)
    const done = later[0]!()
    await vi.advanceTimersByTimeAsync(9_000)
    expect(expired).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1_000)
    await done
    expect(expired).toEqual(['site:home 0', 'catalog 0', 'site:home 0', 'catalog 0'])
    expect(noted).toEqual([])
  })

  it('goes through the one function that does both', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && /revalidateTag\([^)]*expire: 0/.test(readFileSync(`src/${file}`, 'utf8')))
    expect(files).toEqual(['server/admin/shop-cache.ts'])
  })
})
