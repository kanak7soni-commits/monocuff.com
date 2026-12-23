/**
 * What the seed loads so that a new shop can be tried, besides its catalogue (./catalogue.ts) and its
 * sample customers: the staff accounts and the starting offer and code. All are stand-ins for the
 * owner to replace (design/DESIGN.md §16). Named here once, for the seed (scripts/seed.ts) and for
 * Before you open, which says what is still in use (src/server/admin/before-opening.ts).
 */

import type { DiscountRule } from '@/lib/discounts'
import { rupees } from '@/lib/money'

/** Loaded on a developer's computer only, never on a host: their password is in the README. */
export const SAMPLE_STAFF = [
  { email: 'priya@stitchford.com', name: 'Priya Nair', role: 'owner' },
  { email: 'arjun@stitchford.com', name: 'Arjun Shah', role: 'manager' },
  { email: 'neha@stitchford.com', name: 'Neha Kulkarni', role: 'assistant' },
] as const
export const SAMPLE_STAFF_PASSWORD = 'stitchford-office-2026'

/** Two shirts together at one price, and a percentage off a first order (design/STITCHFORD.md §6). */
export const STARTING_OFFER = { kind: 'offer', code: null, rule: { type: 'bundle', quantity: 2, price: rupees(1_799) } satisfies DiscountRule } as const
export const STARTING_CODE = { kind: 'code', code: 'WELCOME10', rule: { type: 'percent', percent: 10, cap: rupees(200) } satisfies DiscountRule } as const
