import 'server-only'

import { eq, inArray, or } from 'drizzle-orm'
import type { CustomerPerson } from './customer-data'
import { db, type Tx } from './db/client'
import { codBlocks, users } from './db/schema'

/** Numbers and addresses as the table has them: each once, in small letters. */
const asKept = (contacts: readonly (string | null | undefined)[]) => [...new Set(contacts.filter((c): c is string => Boolean(c)).map((c) => c.toLowerCase()))]

/**
 * Customers who are not offered cash on delivery (the customer's page in the office). The choice is
 * kept by mobile number and email address, so it holds signed in, as a guest, and at the payment page.
 */
export async function codBlocked(contacts: readonly (string | null | undefined)[], tx: Tx | typeof db = db): Promise<boolean> {
  const known = asKept(contacts)
  if (!known.length) return false
  const [row] = await tx.select({ contact: codBlocks.contact }).from(codBlocks).where(inArray(codBlocks.contact, known)).limit(1)
  return Boolean(row)
}

/** The same for an order, or for the customer at checkout: by its own mobile number and email address, and by those of the account that places it. */
export async function codBlockedFor(order: { userId: string | null; mobile: string | null; email: string | null }): Promise<boolean> {
  const [account] = order.userId ? await db.select({ mobile: users.mobile, email: users.email }).from(users).where(eq(users.id, order.userId)) : []
  return codBlocked([order.mobile, order.email, account?.mobile, account?.email])
}

/** Stops cash on delivery for a customer's number and address. What is stopped in one step has one time (`created_at`), so that it can be lifted together. */
export async function stopCod(tx: Tx, contacts: readonly (string | null | undefined)[]): Promise<void> {
  const known = asKept(contacts)
  if (known.length) await tx.insert(codBlocks).values(known.map((contact) => ({ contact }))).onConflictDoNothing()
}

/**
 * Offers it to a customer again: for what `codContacts` gives, and for whatever was stopped in one step
 * with a number or address that is theirs alone, such as the address they had then, though they use
 * another by now. One they share says nothing of a step: it may have been stopped with somebody else,
 * whose own number stays stopped.
 */
export async function offerCod(tx: Tx, person: Pick<CustomerPerson, 'mobile' | 'email' | 'contacts' | 'typed'>): Promise<void> {
  const steps = tx.select({ createdAt: codBlocks.createdAt }).from(codBlocks).where(inArray(codBlocks.contact, asKept([...person.contacts, ...person.typed])))
  await tx.delete(codBlocks).where(or(inArray(codBlocks.contact, asKept(codContacts(person))), inArray(codBlocks.createdAt, steps)))
}

/** The numbers and addresses that say whether a customer is stopped, and that a stop is lifted from: what they use now, and any other that is theirs alone, as an earlier order may carry. */
export const codContacts = ({ mobile, email, contacts, typed }: Pick<CustomerPerson, 'mobile' | 'email' | 'contacts' | 'typed'>) => [mobile, email, ...contacts, ...typed]
