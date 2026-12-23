import 'server-only'

import { createHmac } from 'node:crypto'
import { isIPv4, isIPv6 } from 'node:net'
import { and, eq, gt, lt, lte, sql } from 'drizzle-orm'
import { headers } from 'next/headers'
import { db, type Tx } from './db/client'
import { rateLimitHits } from './db/schema'
import { env } from './env'

/**
 * Limits on how often something can be tried: sign-in codes, passwords, orders, order tracking,
 * Notify me, the newsletter and search. Attempts are counted in the database (rate_limit_hits), so a limit
 * holds across server instances and restarts. What is counted (a mobile number, an email address,
 * a session, a network address) is stored only as an HMAC.
 *
 * A rule names a bucket (what is limited), the key counted, and how many attempts the key may
 * make in a sliding window. A rule whose key is missing (no session yet, no network address
 * outside a request) is skipped.
 */

export interface RateRule {
  bucket: string
  key: string | null | undefined
  max: number
  windowSeconds: number
}

/** Refused: how long until the next attempt is allowed, and which rule's bucket is used up. */
export type RateVerdict = { ok: true } | { ok: false; retryInSeconds: number; bucket: string }

interface ActiveRule extends RateRule {
  hash: string
}

function hashKey(bucket: string, key: string): string {
  return createHmac('sha256', env.SESSION_SECRET).update(`${bucket}\u0000${key}`).digest('base64url')
}

function active(rules: readonly RateRule[]): ActiveRule[] {
  return rules
    .filter((r): r is RateRule & { key: string } => typeof r.key === 'string' && r.key.length > 0)
    .map((r) => ({ ...r, hash: hashKey(r.bucket, r.key) }))
    .sort((a, b) => (a.bucket + a.hash < b.bucket + b.hash ? -1 : 1))
}

function windowStart(rule: RateRule, now: Date): Date {
  return new Date(now.getTime() - rule.windowSeconds * 1000)
}

async function evaluate(tx: Tx | typeof db, rules: readonly ActiveRule[], now: Date): Promise<RateVerdict> {
  let wait = 0
  let bucket = ''
  for (const rule of rules) {
    const [row] = await tx
      .select({ count: sql<number>`count(*)::int`, oldest: sql<Date | string | null>`min(${rateLimitHits.at})` })
      .from(rateLimitHits)
      // No upper bound: attempts sent at the same moment take their times before they queue for
      // the lock, so one stamped a millisecond after this one may already be counted, and must be.
      .where(and(eq(rateLimitHits.bucket, rule.bucket), eq(rateLimitHits.key, rule.hash), gt(rateLimitHits.at, windowStart(rule, now))))
    if ((row?.count ?? 0) < rule.max || !row?.oldest) continue
    const oldest = new Date(row.oldest).getTime()
    const ruleWait = Math.max(1, Math.ceil((oldest + rule.windowSeconds * 1000 - now.getTime()) / 1000))
    if (ruleWait > wait) {
      wait = ruleWait
      bucket = rule.bucket
    }
  }
  return wait > 0 ? { ok: false, retryInSeconds: wait, bucket } : { ok: true }
}

async function insertHits(tx: Tx | typeof db, rules: readonly ActiveRule[], now: Date) {
  if (rules.length) await tx.insert(rateLimitHits).values(rules.map((r) => ({ bucket: r.bucket, key: r.hash, at: now })))
}

/**
 * Counts one attempt against every rule, unless one of them is used up: then nothing is counted
 * and the answer says how long until the next attempt is allowed. Concurrent attempts on the same
 * key queue behind each other, so a burst cannot slip past the limit.
 */
export async function takeRate(rules: readonly RateRule[], now = new Date()): Promise<RateVerdict> {
  const list = active(rules)
  if (!list.length) return { ok: true }
  return db.transaction(async (tx) => {
    for (const rule of list) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${rule.bucket}), hashtext(${rule.hash}))`)
      // What has left the window is no longer needed.
      await tx
        .delete(rateLimitHits)
        .where(and(eq(rateLimitHits.bucket, rule.bucket), eq(rateLimitHits.key, rule.hash), lte(rateLimitHits.at, windowStart(rule, now))))
    }
    const verdict = await evaluate(tx, list, now)
    if (verdict.ok) await insertHits(tx, list, now)
    return verdict
  })
}

/**
 * Gives back the attempt `takeRate(rules, at)` counted (a password that turned out to be right,
 * say), so a limit on failures can still count every attempt the moment it starts. Limits that
 * only checked first and counted afterwards would let a burst of attempts sent at once through.
 */
export async function releaseRate(rules: readonly RateRule[], at: Date): Promise<void> {
  for (const rule of active(rules)) {
    const [hit] = await db
      .select({ id: rateLimitHits.id })
      .from(rateLimitHits)
      .where(and(eq(rateLimitHits.bucket, rule.bucket), eq(rateLimitHits.key, rule.hash), eq(rateLimitHits.at, at)))
      .limit(1)
    if (hit) await db.delete(rateLimitHits).where(eq(rateLimitHits.id, hit.id))
  }
}

/** Forgets the attempts counted for these rules' keys (after a successful sign-in, say). */
export async function clearRate(rules: readonly RateRule[]): Promise<void> {
  for (const rule of active(rules)) {
    await db.delete(rateLimitHits).where(and(eq(rateLimitHits.bucket, rule.bucket), eq(rateLimitHits.key, rule.hash)))
  }
}

/** Deletes attempts older than any window (a day). Run by the scheduled job; returns how many went. */
export async function pruneRateLimits(now = new Date()): Promise<number> {
  const removed = await db
    .delete(rateLimitHits)
    .where(lt(rateLimitHits.at, new Date(now.getTime() - 86_400_000)))
    .returning({ id: rateLimitHits.id })
  return removed.length
}

/** "45 seconds", "1 minute", "12 minutes", "22 hours": how long to wait, for a customer message. */
export function waitPhrase(seconds: number): string {
  const [size, unit] = seconds < 60 ? [1, 'second'] : seconds <= 3600 ? [60, 'minute'] : [3600, 'hour']
  const amount = Math.max(1, Math.ceil(seconds / size))
  return `${amount} ${amount === 1 ? unit : `${unit}s`}`
}

/**
 * The network address the request came from, for limits that should not reset when a browser
 * drops its cookies. Taken from X-Real-IP, else the first X-Forwarded-For entry: the host in front
 * of the shop (Vercel, Cloudflare, a load balancer) must set these, overwriting what the browser
 * sent. An IPv6 address counts by its /64 network, which one household or phone is given.
 * Null outside a request.
 */
export async function clientAddress(): Promise<string | null> {
  let list: Headers
  try {
    list = await headers()
  } catch {
    return null
  }
  const raw = list.get('x-real-ip')?.trim() || list.get('x-forwarded-for')?.split(',')[0]?.trim() || ''
  return normaliseAddress(raw)
}

export function normaliseAddress(raw: string): string | null {
  const address = raw.replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
  if (mapped && isIPv4(mapped[1]!)) return mapped[1]!
  if (isIPv4(address)) return address
  if (!isIPv6(address)) return null
  const groups = expandIPv6(address)
  return groups ? `${groups.slice(0, 4).join(':')}::/64` : null
}

function expandIPv6(address: string): string[] | null {
  const [head, tail] = address.toLowerCase().split('::') as [string, string | undefined]
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  if (right.at(-1)?.includes('.') || left.at(-1)?.includes('.')) return null
  const missing = 8 - left.length - right.length
  if (missing < 0 || (tail === undefined && missing !== 0)) return null
  const groups = [...left, ...Array<string>(tail === undefined ? 0 : missing).fill('0'), ...right]
  return groups.length === 8 ? groups.map((g) => g.replace(/^0+(?=.)/, '')) : null
}
