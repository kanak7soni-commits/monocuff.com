/**
 * Checks for what the browser sends to Server Actions. Anything can arrive there, whatever the
 * TypeScript types say, so each action checks its arguments before they reach the database.
 * Also the shape of the shop's order and return numbers, whose prefixes come from the store
 * settings (src/theme/store.ts).
 */

import { store } from '@/theme/store'

/** A database row id: a whole number from 1 to the largest PostgreSQL integer. */
export function isRowId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 2_147_483_647
}

const ORDER_NUMBER = new RegExp(`^${store.orderPrefix}-\\d{4,9}$`)

/** An order number as the shop writes it: "TN-0396". */
export function isOrderNumber(value: unknown): value is string {
  return typeof value === 'string' && ORDER_NUMBER.test(value)
}

/** 419 → "TN-0419" */
export function orderNumberFor(n: number): string {
  return `${store.orderPrefix}-${String(n).padStart(4, '0')}`
}

/** 120 → "RT-0120" */
export function returnNumberFor(n: number): string {
  return `${store.returnPrefix}-${String(n).padStart(4, '0')}`
}

/** An order number for hints and error messages: "TN-0396". */
export const EXAMPLE_ORDER_NUMBER = orderNumberFor(396)

/** A payment or address id (a UUID). */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
