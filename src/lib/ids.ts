/**
 * Checks for what the browser sends to Server Actions. Anything can arrive there, whatever the
 * TypeScript types say, so each action checks its arguments before they reach the database.
 * Also the shape of the shop's order and return numbers, whose prefixes come from src/theme/store.ts
 * and are fixed in code (src/server/site/README.md): stored numbers, invoices and the lookups that
 * read them depend on them.
 */

import { store } from '@/theme/store'

/** A database row id: a whole number from 1 to the largest PostgreSQL integer. */
export function isRowId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 2_147_483_647
}

/** "MC": order numbers read MC-0419. Fixed in code. */
export const ORDER_PREFIX: string = store.orderPrefix
/** "RT": returns read RT-0120. Fixed in code. */
export const RETURN_PREFIX: string = store.returnPrefix

const ORDER_NUMBER = new RegExp(`^${ORDER_PREFIX}-\\d{4,9}$`)

/** An order number as the shop writes it: "MC-0396". */
export function isOrderNumber(value: unknown): value is string {
  return typeof value === 'string' && ORDER_NUMBER.test(value)
}

/** 419 → "MC-0419" */
export function orderNumberFor(n: number): string {
  return `${ORDER_PREFIX}-${String(n).padStart(4, '0')}`
}

/** 120 → "RT-0120" */
export function returnNumberFor(n: number): string {
  return `${RETURN_PREFIX}-${String(n).padStart(4, '0')}`
}

/** An order number for hints and error messages: "MC-0396". */
export const EXAMPLE_ORDER_NUMBER = orderNumberFor(396)

const TYPED_ORDER_NUMBER = new RegExp(`^\\s*(?:${ORDER_PREFIX})?[\\s-]*\\d{1,6}\\s*$`, 'i')

/**
 * Whether what a customer typed has the shape of an order number, with the prefix or without it:
 * "MC-0396", "mc 396", "396". The track form checks it in the browser before asking the server,
 * which reads the number itself (src/server/track.ts); the prefix comes from store.ts, so the
 * check follows it.
 */
export function looksLikeOrderNumber(typed: string): boolean {
  return TYPED_ORDER_NUMBER.test(typed)
}

/** A payment or address id (a UUID). */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
