import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { blobStore, databaseUrl, databaseVariableNames, directDatabaseUrl, driverUrl, hostSiteUrl, isPooledUrl, photographStorage } from '@/lib/hosting'

describe('database addresses from the host', () => {
  it('prefers DATABASE_URL and falls back to POSTGRES_URL', () => {
    expect(databaseUrl({ DATABASE_URL: 'postgres://a', POSTGRES_URL: 'postgres://b' })).toBe('postgres://a')
    expect(databaseUrl({ POSTGRES_URL: 'postgres://b' })).toBe('postgres://b')
    expect(databaseUrl({ DATABASE_URL: '  ' })).toBeUndefined()
  })

  it('migrates over the direct address when the host provides one', () => {
    expect(directDatabaseUrl({ DATABASE_URL: 'postgres://pooled', DATABASE_URL_UNPOOLED: 'postgres://direct' })).toBe('postgres://direct')
    expect(directDatabaseUrl({ POSTGRES_URL: 'postgres://pooled', POSTGRES_URL_NON_POOLING: 'postgres://direct' })).toBe('postgres://direct')
    expect(directDatabaseUrl({ DATABASE_URL: 'postgres://only' })).toBe('postgres://only')
  })

  it('finds a prefixed address set by a host integration', () => {
    expect(databaseUrl({ STORAGE_DATABASE_URL: 'postgres://prefixed' })).toBe('postgres://prefixed')
    expect(databaseUrl({ NEON_POSTGRES_URL: 'postgres://neon' })).toBe('postgres://neon')
    expect(databaseUrl({ DATABASE_URL: 'postgres://plain', STORAGE_DATABASE_URL: 'postgres://prefixed' })).toBe('postgres://plain')
    expect(directDatabaseUrl({ STORAGE_DATABASE_URL: 'postgres://pooled', STORAGE_DATABASE_URL_UNPOOLED: 'postgres://direct' })).toBe('postgres://direct')
    expect(databaseUrl({ DATABASE_URL_UNPOOLED: 'postgres://direct-only' })).toBeUndefined()
  })

  it('names the database settings it sees, never their values', () => {
    expect(databaseVariableNames({ DATABASE_URL: 'postgres://secret', PGHOST: 'h', HOME: '/root' })).toBe('DATABASE_URL, PGHOST')
    expect(databaseVariableNames({ HOME: '/root' })).toBe('none')
  })

  it('recognises transaction poolers', () => {
    expect(isPooledUrl('postgresql://u:p@ep-cool-name-123-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require')).toBe(true)
    expect(isPooledUrl('postgresql://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres')).toBe(true)
    expect(isPooledUrl('postgres://u:p@db.example.in:5432/shop?pgbouncer=true')).toBe(true)
    expect(isPooledUrl('postgresql://u:p@ep-cool-name-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require')).toBe(false)
    expect(isPooledUrl('postgres://tenter:tenter@127.0.0.1:5432/tenter')).toBe(false)
  })

  it('leaves out the words that other programs read in an address, over which PostgreSQL refuses the connection', () => {
    const supabase = 'postgres://postgres.abc:pa%3Fss@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'
    expect(driverUrl(`${supabase}?sslmode=require&supa=base-pooler.x`)).toBe(`${supabase}?sslmode=require`)
    expect(driverUrl(`${supabase}?pgbouncer=true&connection_limit=1&schema=public`)).toBe(supabase)
    const neon = 'postgresql://u:p@ep-cool-name-123-pooler.ap-southeast-1.aws.neon.tech/neondb'
    expect(driverUrl(`${neon}?sslmode=require&channel_binding=require`)).toBe(`${neon}?sslmode=require`)
    expect(driverUrl(`${neon}?channel_binding=require&sslmode=require&options=endpoint%3Dep-cool&TimeZone=UTC`)).toBe(`${neon}?sslmode=require&options=endpoint%3Dep-cool&TimeZone=UTC`)
    expect(driverUrl('postgres://tenter:tenter@127.0.0.1:5432/tenter')).toBe('postgres://tenter:tenter@127.0.0.1:5432/tenter')
    expect(driverUrl('postgres://u:p@one.example.in:5432,two.example.in:5432/shop?target_session_attrs=read-write&')).toBe('postgres://u:p@one.example.in:5432,two.example.in:5432/shop?target_session_attrs=read-write')
  })

  it('gives the driver no other address, in the shop or in a script', () => {
    const files = ['src/server/db/pool.ts', 'scripts/migrate.ts', 'scripts/seed.ts', 'scripts/setup-db.ts', 'scripts/admin-create.ts'].map((path) => readFileSync(path, 'utf8'))
    for (const file of files) {
      const opened = [...file.matchAll(/\bpostgres\((\w+)(\(url\))?/g)]
      expect(opened.length).toBeGreaterThan(0)
      for (const [, name] of opened) expect(name === 'driverUrl' || (name === 'url' && file.includes('const url = driverUrl('))).toBe(true)
    }
  })
})

describe('the storage for photographs from the host', () => {
  const STORE = 'store_abc123'
  const TOKEN = 'vercel_blob_rw_abc123_secret'

  it('is the Blob store connected to the project: its token where the connection has one, else its id', () => {
    expect(blobStore({ BLOB_STORE_ID: STORE })).toEqual({ storeId: STORE })
    expect(blobStore({ BLOB_READ_WRITE_TOKEN: TOKEN })).toEqual({ token: TOKEN })
    expect(blobStore({ BLOB_STORE_ID: STORE, BLOB_READ_WRITE_TOKEN: TOKEN })).toEqual({ token: TOKEN })
    expect(blobStore({ BLOB_READ_WRITE_TOKEN: ' ', BLOB_STORE_ID: '' })).toBeUndefined()
  })

  it('is found under a prefix chosen for the connection, and never taken from another service', () => {
    expect(blobStore({ PHOTOS_STORE_ID: STORE })).toEqual({ storeId: STORE })
    expect(blobStore({ PHOTOS_READ_WRITE_TOKEN: TOKEN })).toEqual({ token: TOKEN })
    expect(blobStore({ BLOB_STORE_ID: STORE, ARCHIVE_STORE_ID: 'store_other' })).toEqual({ storeId: STORE })
    expect(blobStore({ BLOB_STORE_ID: STORE, ARCHIVE_READ_WRITE_TOKEN: TOKEN })).toEqual({ storeId: STORE })
    expect(blobStore({ SEARCH_STORE_ID: '42', KV_READ_WRITE_TOKEN: 'another-kind' })).toBeUndefined()
  })

  it('is missing on Vercel until a store is connected, and no concern of a host with a disk', () => {
    expect(photographStorage({ VERCEL: '1' })).toBe(false)
    expect(photographStorage({ VERCEL: '1', BLOB_STORE_ID: STORE })).toBe(true)
    expect(photographStorage({})).toBeNull()
  })
})

describe('the site address from the host', () => {
  it('uses SITE_URL, else the Vercel production address', () => {
    expect(hostSiteUrl({ SITE_URL: 'https://www.stitchford.com', VERCEL_PROJECT_PRODUCTION_URL: 'e-com.vercel.app' })).toBe('https://www.stitchford.com')
    expect(hostSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: 'e-com.vercel.app' })).toBe('https://e-com.vercel.app')
    expect(hostSiteUrl({})).toBeUndefined()
  })
})
