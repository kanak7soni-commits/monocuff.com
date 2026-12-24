import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EXAMPLE_SESSION_SECRET, readHostSettings } from '@/lib/host-settings'

/** The settings the shop runs on, as a host or .env.local gives them. */

const SECRET = 'a-secret-of-our-own-a-secret-of-our-own'
const HOSTED = { DATABASE_URL: 'postgres://shop:secret@db.example.in:5432/shop', SESSION_SECRET: SECRET, SITE_URL: 'https://www.example.in', NODE_ENV: 'production' }

const problems = (env: Record<string, string | undefined>) => {
  const read = readHostSettings(env)
  return read.ok ? [] : read.problems
}

describe('the settings of a host', () => {
  it('need a database and a secret; the rest has a value of its own, blank or left out', () => {
    expect(readHostSettings({ DATABASE_URL: HOSTED.DATABASE_URL, SESSION_SECRET: SECRET, PAYMENT_PROVIDER: '', MESSAGE_PROVIDER: ' ', CRON_SECRET: '', EMAIL_FROM: '' })).toMatchObject({
      ok: true,
      settings: { SITE_URL: 'http://localhost:3000', PAYMENT_PROVIDER: 'test', MESSAGE_PROVIDER: 'outbox', NODE_ENV: 'development' },
    })
    expect(problems({})).toEqual([expect.stringContaining('DATABASE_URL is not set.'), expect.stringContaining('SESSION_SECRET is not set.')])
  })

  it('are refused with a sentence that names each one', () => {
    const wrong = { SESSION_SECRET: 'short', SITE_URL: 'www.example.in', PAYMENT_PROVIDER: 'razorpay', MESSAGE_PROVIDER: 'smtp', EMAIL_FROM: 'orders', CRON_SECRET: 'short', DATABASE_URL: 'shop' }
    const found = problems(wrong)
    for (const name of Object.keys(wrong)) expect(found.filter((problem) => problem.includes(name)), name).toHaveLength(1)
    expect(problems({ ...HOSTED, MESSAGE_PROVIDER: 'resend' })).toEqual(['RESEND_API_KEY is not set. MESSAGE_PROVIDER=resend needs the API key of the store’s Resend account.'])
    // Nothing of a value is repeated: the words go to build logs.
    expect(found.join(' ')).not.toMatch(/razorpay|smtp/)
  })

  it('refuse the secret of .env.example on a real address, and allow it on this computer', () => {
    expect(readFileSync('.env.example', 'utf8')).toContain(`SESSION_SECRET=${EXAMPLE_SESSION_SECRET}\n`)
    expect(problems({ ...HOSTED, SESSION_SECRET: EXAMPLE_SESSION_SECRET })).toEqual([expect.stringContaining('SESSION_SECRET is still the example')])
    expect(problems({ ...HOSTED, SITE_URL: undefined, VERCEL_PROJECT_PRODUCTION_URL: 'shop.vercel.app', SESSION_SECRET: EXAMPLE_SESSION_SECRET })).toHaveLength(1)
    expect(problems({ ...HOSTED, SITE_URL: 'http://localhost:3000', SESSION_SECRET: EXAMPLE_SESSION_SECRET })).toEqual([])
  })
})

const frameworkSettings = async (phase: string) => {
  vi.resetModules()
  return (await import('../../next.config')).default(phase)
}

describe('the names of the Server Actions', () => {
  afterEach(() => vi.unstubAllEnvs())
  const key = async (phase: string, secret: string | undefined, given?: string) => {
    vi.stubEnv('SESSION_SECRET', secret)
    vi.stubEnv('NEXT_SERVER_ACTIONS_ENCRYPTION_KEY', given)
    await frameworkSettings(phase)
    return process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY
  }

  it('are the same in every build of the shop, so that a page opened before a deployment goes on working', async () => {
    const first = await key('phase-production-build', HOSTED.SESSION_SECRET)
    expect(Buffer.from(first!, 'base64')).toHaveLength(32)
    expect(await key('phase-production-build', HOSTED.SESSION_SECRET)).toBe(first)
    expect(await key('phase-production-build', `${HOSTED.SESSION_SECRET}-another`)).not.toBe(first)
    expect(first).not.toContain(HOSTED.SESSION_SECRET)
  })

  it('are left as the host set them, to the framework without a secret, and as they were built when the shop starts', async () => {
    expect(await key('phase-production-build', HOSTED.SESSION_SECRET, 'the-host’s-own')).toBe('the-host’s-own')
    expect(await key('phase-production-build', undefined)).toBeUndefined()
    expect(await key('phase-production-server', HOSTED.SESSION_SECRET)).toBeUndefined()
  })
})

describe('the pages the shop has drawn', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('are kept by its own page cache on a server of its own, and by the host on Vercel, which a cache set here would hide a change from', async () => {
    const cache = async (host: Record<string, string>) => {
      for (const name of ['VERCEL', 'NOW_BUILDER']) vi.stubEnv(name, host[name])
      return (await frameworkSettings('phase-production-build')).cacheHandler
    }
    expect(await cache({})).toMatch(/src\/server\/page-cache\.cjs$/)
    expect(await cache({ VERCEL: '1' })).toBeUndefined()
    // Vercel names itself to a build also where the project hides its system environment variables.
    expect(await cache({ NOW_BUILDER: '1' })).toBeUndefined()
  })
})

describe('the development site', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('answers this computer’s own addresses on its networks, so that a phone can open it; the real site has no such list', async () => {
    const config = (mode: string) => {
      vi.stubEnv('NODE_ENV', mode)
      return frameworkSettings(mode === 'production' ? 'phase-production-server' : 'phase-development-server')
    }
    vi.doMock('node:os', () => ({
      networkInterfaces: () => ({
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
        wlan0: [
          { address: '192.168.1.20', family: 'IPv4', internal: false },
          { address: 'fe80::1', family: 'IPv6', internal: false },
        ],
      }),
    }))
    expect((await config('development')).allowedDevOrigins).toEqual(['192.168.1.20'])
    expect(await config('production')).not.toHaveProperty('allowedDevOrigins')
    vi.doUnmock('node:os')
  })
})
