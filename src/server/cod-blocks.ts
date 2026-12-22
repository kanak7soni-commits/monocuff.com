import 'server-only'

import { inArray } from 'drizzle-orm'
import { db, type Tx } from './db/client'
import { codBlocks } from './db/schema'

/**
 * Customers who are not offered cash on delivery (the customer's page in the office). The choice is
 * kept by mobile number and email address, so it holds signed in, as a guest, and at the payment page.
 */
export async function codBlocked(contacts: readonly (string | null | undefined)[], tx: Tx | typeof db = db): Promise<boolean> {
  const known = [...new Set(contacts.filter((c): c is string => Boolean(c)).map((c) => c.toLowerCase()))]
  if (!known.length) return false
  const [row] = await tx.select({ contact: codBlocks.contact }).from(codBlocks).where(inArray(codBlocks.contact, known)).limit(1)
  return Boolean(row)
}

export async function setCodBlocked(tx: Tx, contacts: readonly (string | null | undefined)[], blocked: boolean): Promise<void> {
  const known = [...new Set(contacts.filter((c): c is string => Boolean(c)).map((c) => c.toLowerCase()))]
  if (!known.length) return
  if (blocked) await tx.insert(codBlocks).values(known.map((contact) => ({ contact }))).onConflictDoNothing()
  else await tx.delete(codBlocks).where(inArray(codBlocks.contact, known))
}
