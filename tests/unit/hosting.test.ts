import { describe, expect, it } from 'vitest'
import { databaseUrl, databaseVariableNames, directDatabaseUrl, hostSiteUrl, isPooledUrl } from '@/lib/hosting'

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
})

describe('the site address from the host', () => {
  it('uses SITE_URL, else the Vercel production address', () => {
    expect(hostSiteUrl({ SITE_URL: 'https://www.stitchford.com', VERCEL_PROJECT_PRODUCTION_URL: 'e-com.vercel.app' })).toBe('https://www.stitchford.com')
    expect(hostSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: 'e-com.vercel.app' })).toBe('https://e-com.vercel.app')
    expect(hostSiteUrl({})).toBeUndefined()
  })
})
