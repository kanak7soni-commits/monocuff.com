/**
 * Checks for what the browser sends to Server Actions. Anything can arrive there, whatever the
 * TypeScript types say, so each action checks its arguments before they reach the database.
 */

/** A database row id: a whole number from 1 to the largest PostgreSQL integer. */
export function isRowId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 2_147_483_647
}

/** An order number as the shop writes it: "TN-0396". */
export function isOrderNumber(value: unknown): value is string {
  return typeof value === 'string' && /^TN-\d{4,9}$/.test(value)
}

/** A payment or address id (a UUID). */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
