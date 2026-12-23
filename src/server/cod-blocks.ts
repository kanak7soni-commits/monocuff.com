import 'server-only'

import { inArray } from 'drizzle-orm'
import type { CustomerPerson } from './customer-data'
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

/**
 * Stops cash on delivery for these numbers and addresses, or offers it again. What is stopped in one
 * step is one customer's and has one time (`created_at`), so it is lifted together: the address they
 * had then goes with the number, though they use another by now.
 */
export async function setCodBlocked(tx: Tx, contacts: readonly (string | null | undefined)[], blocked: boolean): Promise<void> {
  const known = [...new Set(contacts.filter((c): c is string => Boolean(c)).map((c) => c.toLowerCase()))]
  if (!known.length) return
  if (blocked) await tx.insert(codBlocks).values(known.map((contact) => ({ contact }))).onConflictDoNothing()
  else await tx.delete(codBlocks).where(inArray(codBlocks.createdAt, tx.select({ createdAt: codBlocks.createdAt }).from(codBlocks).where(inArray(codBlocks.contact, known))))
}

/** The numbers and addresses that say whether a customer is stopped, and that a stop is lifted from: what they use now, and any other that is theirs alone, as an earlier order may carry. */
export const codContacts = ({ mobile, email, contacts }: Pick<CustomerPerson, 'mobile' | 'email' | 'contacts'>) => [mobile, email, ...contacts]
