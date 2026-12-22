/**
 * What a staff account's details must look like, shared by the office's forms and actions
 * (src/server/admin/*) and the scripts that create accounts (scripts/admin-create.ts,
 * scripts/seed.ts). Error messages are the ones staff read beside each field.
 */

import { z } from 'zod'

export const STAFF_PASSWORD_MIN = 12
export const STAFF_PASSWORD_MAX = 256

export const staffEmailSchema = z
  .string({ error: 'Enter an email address.' })
  .trim()
  .toLowerCase()
  .min(1, 'Enter an email address.')
  .max(254, 'Enter an email address, for example name@example.in.')
  .email('Enter an email address, for example name@example.in.')

export const staffNameSchema = z
  .string({ error: 'Enter the staff member’s full name.' })
  .trim()
  .min(2, 'Enter the staff member’s full name.')
  .max(80, 'Use 80 characters or fewer.')

export const staffPasswordSchema = z
  .string({ error: 'Enter a password.' })
  .min(STAFF_PASSWORD_MIN, `Use at least ${STAFF_PASSWORD_MIN} characters.`)
  .max(STAFF_PASSWORD_MAX, `Use ${STAFF_PASSWORD_MAX} characters or fewer.`)
  .refine((p) => p.trim().length >= STAFF_PASSWORD_MIN, `Use at least ${STAFF_PASSWORD_MIN} characters other than spaces.`)

export const staffRoleSchema = z.enum(['owner', 'manager', 'assistant'], { error: 'Choose a role.' })

export function normaliseStaffEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

/** Letters and figures that cannot be mistaken for one another when read aloud or copied by hand. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

/** A uniformly random index below `size`, from Web Crypto (Node 20 and browsers alike). */
function randomIndex(size: number): number {
  const limit = Math.floor(0x1_0000_0000 / size) * size
  const word = new Uint32Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(word)
    if (word[0]! < limit) return word[0]! % size
  }
}

/**
 * A temporary password to give a new staff member or after a reset: four groups of four
 * ("kq7m-x3pt-9wnc-h2fd", about 79 bits). The staff member chooses their own when they sign in.
 */
export function generateStaffPassword(): string {
  return groupsOfFour(4)
}

/** One of an owner's recovery codes: three groups of four ("kq7m-x3pt-9wnc", about 59 bits), each used once. */
export function generateRecoveryCode(): string {
  return groupsOfFour(3)
}

function groupsOfFour(groups: number): string {
  return Array.from({ length: groups }, () => Array.from({ length: 4 }, () => ALPHABET[randomIndex(ALPHABET.length)]).join('')).join('-')
}
