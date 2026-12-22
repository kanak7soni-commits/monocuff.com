import 'server-only'

import { asc, count, eq } from 'drizzle-orm'
import { z } from 'zod'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { OFFICE_NOTICES } from '@/lib/office-notices'
import { db } from '../db/client'
import { officeNotices } from '../db/schema'
import { recordAction } from './audit'
import { can } from './permissions'
import type { Actor } from './refunds'
import { refusalFor } from './session'
import { Refusal, transact } from './tx'

/*
 * Settings, Office notices: the addresses in the shop that are emailed when something needs doing,
 * and which notices each receives (src/server/office-notices.ts writes them). Owners change it.
 */

export type OfficeAddress = typeof officeNotices.$inferSelect

const MOST = 20
const email = z.string().trim().toLowerCase().max(254).email('Enter a valid email address.')
const ticked = z.literal('on').optional().transform(Boolean)
const addressSchema = z.object({ email, was: email.optional(), newOrder: ticked, returnBooked: ticked, refundDue: ticked, soldOut: ticked })

export async function officeAddresses(): Promise<OfficeAddress[]> {
  return db.select().from(officeNotices).orderBy(asc(officeNotices.createdAt), asc(officeNotices.email))
}

/** Adds an address, or changes the one it `was`, with the notices it receives. */
export async function saveOfficeAddress(actor: Actor, raw: unknown): Promise<AdminResult> {
  if (!can(actor.role, 'settings.edit')) return refused(refusalFor('settings.edit'))
  const parsed = addressSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { was, ...input } = parsed.data
  const chosen = OFFICE_NOTICES.filter((n) => input[n.key]).map((n) => n.label.toLowerCase())
  if (!chosen.length) return { ok: false, message: 'Please check the details.', fieldErrors: { notices: 'Choose at least one notice.' } }
  return transact(async (tx): Promise<AdminResult> => {
    if (input.email !== was) {
      const [taken] = await tx.select({ email: officeNotices.email }).from(officeNotices).where(eq(officeNotices.email, input.email))
      if (taken) return { ok: false, message: 'Please check the details.', fieldErrors: { email: 'This address is already on the list.' } }
    }
    if (was) {
      const changed = await tx.update(officeNotices).set(input).where(eq(officeNotices.email, was)).returning({ email: officeNotices.email })
      if (!changed.length) return refused('This address is no longer on the list. Please reload the page.')
    } else {
      const [row] = await tx.select({ n: count() }).from(officeNotices)
      if ((row?.n ?? 0) >= MOST) return refused(`Up to ${MOST} addresses can receive notices. Remove one first.`)
      const added = await tx.insert(officeNotices).values(input).onConflictDoNothing().returning({ email: officeNotices.email })
      if (!added.length) throw new Refusal(refused('This address is already on the list.'))
    }
    await recordAction(tx, actor, 'site.notices_changed', 'site', 'notices', { email: input.email, change: `receives: ${chosen.join(', ')}.` })
    return { ok: true, message: was ? 'Changes saved.' : `${input.email} added.` }
  })
}

export async function removeOfficeAddress(actor: Actor, raw: unknown): Promise<AdminResult> {
  if (!can(actor.role, 'settings.edit')) return refused(refusalFor('settings.edit'))
  const parsed = z.object({ email }).safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const gone = await tx.delete(officeNotices).where(eq(officeNotices.email, parsed.data.email)).returning({ email: officeNotices.email })
    if (!gone.length) return refused('This address is no longer on the list. Please reload the page.')
    await recordAction(tx, actor, 'site.notices_changed', 'site', 'notices', { email: parsed.data.email, change: 'was removed.' })
    return { ok: true, message: `${parsed.data.email} removed.` }
  })
}
