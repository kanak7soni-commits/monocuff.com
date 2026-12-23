/**
 * Password hashing with scrypt, shared by customer accounts (src/server/auth.ts), staff accounts
 * (src/server/admin/auth.ts) and the scripts that create them (scripts/seed.ts,
 * scripts/admin-create.ts). Stored as "scrypt$<salt, base64>$<key, base64>": a random 16-byte
 * salt and a 64-byte key. Node only (node:crypto); never import it from a Client Component.
 */

import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(password, salt, 64)
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`
}

/** Whether `password` matches a hash made by hashPassword. Compared in constant time. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, keyB64] = stored.split('$')
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false
  const expected = Buffer.from(keyB64, 'base64')
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length)
  return timingSafeEqual(key, expected)
}

/** Takes as long as checking a password, for an account that does not exist (so it cannot be told apart). */
export async function decoyPasswordCheck(password: string): Promise<false> {
  await scrypt(password, DECOY_SALT, 64)
  return false
}

const DECOY_SALT = randomBytes(16)
