import 'server-only'

import { and, asc, count, desc, eq, ilike, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { formatFullDate, istDay } from '@/lib/dates'
import { istDateTime } from '@/lib/admin-orders'
import { pageWindow } from '@/lib/admin-query'
import { invalid, refused, type AdminResult } from '@/lib/admin-result'
import { answerBy, answerDue, COMPLAINT_CHANNELS, complaintNumberFor, complaintSeen, isComplaintNumber, type ComplaintState } from '@/lib/complaints'
import { isOrderNumber } from '@/lib/ids'
import { customerTold, isReached } from '@/lib/updates'
import { NO_LINKS_IN_MESSAGES, writtenAsLink } from '@/lib/written-links'
import { normaliseMobile } from '../auth'
import { complaintReach } from '../customer-reach'
import { db, type Tx } from '../db/client'
import { complaintNotes, complaints, orders, staff } from '../db/schema'
import { sendComplaintAcknowledged, sendComplaintAnswered } from '../messages'
import { transactOnce } from '../once'
import { getSettings } from '../site'
import { listActions, recordAction, type AuditEntry } from './audit'
import { changedSince } from './changed-since'
import { can, type Permission } from './permissions'
import type { Actor } from './refunds'
import { refusalFor } from './session'
import { transact } from './tx'

/*
 * Shop, Complaints: the register the Consumer Protection (E-Commerce) Rules ask a shop to keep.
 * Anyone in the office records one as it arrives, acknowledges it and keeps notes; managers and
 * owners send the shop's answer. /legal/grievance promises the reference number, the copy and both dates.
 */

export const COMPLAINT_PAGE_SIZE = 25

export type ComplaintRow = typeof complaints.$inferSelect & { orderNumber: string | null }

export interface ComplaintFilter {
  /** Reference number, name, mobile number, email address or order number. */
  q?: string
  state?: ComplaintState
  page?: number
  pageSize?: number
}

const inState: Record<ComplaintState, SQL> = {
  acknowledge: and(isNull(complaints.acknowledgedAt), isNull(complaints.answeredAt))!,
  answer: and(isNotNull(complaints.acknowledgedAt), isNull(complaints.answeredAt))!,
  answered: isNotNull(complaints.answeredAt),
}

/** Complaints to answer first, the longest waiting at the top, then those answered, newest first. */
export async function listComplaints(filter: ComplaintFilter & { open?: boolean } = {}): Promise<{ rows: ComplaintRow[]; total: number }> {
  const where: SQL[] = []
  const q = filter.q?.trim().slice(0, 120)
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`
    const digits = q.replace(/\D/g, '')
    where.push(or(ilike(complaints.number, like), ilike(complaints.name, like), ilike(complaints.email, like), ilike(orders.number, like), digits.length >= 4 ? ilike(complaints.mobile, `%${digits.slice(-10)}%`) : undefined)!)
  }
  if (filter.state) where.push(inState[filter.state])
  if (filter.open) where.push(isNull(complaints.answeredAt))
  const { limit, offset } = pageWindow(filter.page ?? 1, filter.pageSize ?? COMPLAINT_PAGE_SIZE)
  const [rows, [counted]] = await Promise.all([
    db
      .select({ complaint: complaints, orderNumber: orders.number })
      .from(complaints)
      .leftJoin(orders, eq(orders.id, complaints.orderId))
      .where(and(...where))
      .orderBy(sql`${complaints.answeredAt} desc nulls first`, asc(complaints.receivedAt), desc(complaints.number))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(complaints).leftJoin(orders, eq(orders.id, complaints.orderId)).where(and(...where)),
  ])
  return { rows: rows.map((r) => ({ ...r.complaint, orderNumber: r.orderNumber })), total: counted?.n ?? 0 }
}

export async function complaintCounts(): Promise<Record<'acknowledge' | 'answer', number>> {
  const [row] = await db
    .select({ acknowledge: sql<number>`count(*) filter (where ${inState.acknowledge})::int`, answer: sql<number>`count(*) filter (where ${inState.answer})::int` })
    .from(complaints)
  return { acknowledge: row?.acknowledge ?? 0, answer: row?.answer ?? 0 }
}

export interface ComplaintDetail extends ComplaintRow {
  recordedBy: string
  notes: { id: number; body: string; createdAt: Date; staffName: string }[]
  history: AuditEntry[]
}

export async function getComplaint(number: string): Promise<ComplaintDetail | null> {
  if (!isComplaintNumber(number)) return null
  const [row] = await db
    .select({ complaint: complaints, orderNumber: orders.number, recordedBy: staff.name })
    .from(complaints)
    .innerJoin(staff, eq(staff.id, complaints.createdBy))
    .leftJoin(orders, eq(orders.id, complaints.orderId))
    .where(eq(complaints.number, number))
  if (!row) return null
  const [notes, history] = await Promise.all([
    db
      .select({ id: complaintNotes.id, body: complaintNotes.body, createdAt: complaintNotes.createdAt, staffName: staff.name })
      .from(complaintNotes)
      .innerJoin(staff, eq(staff.id, complaintNotes.staffId))
      .where(eq(complaintNotes.complaintId, row.complaint.id))
      .orderBy(desc(complaintNotes.createdAt), desc(complaintNotes.id)),
    listActions({ entity: 'complaint', entityId: number }, { limit: 100 }),
  ])
  return { ...row.complaint, orderNumber: row.orderNumber, recordedBy: row.recordedBy, notes, history }
}

/* ───────────────────────── Changes ───────────────────────── */

const NOT_FOUND = 'This complaint could not be found. Please reload the page.'
const CHECK = 'Please check the details.'

function denied(actor: Actor, permission: Permission): AdminResult | null {
  return can(actor.role, permission) ? null : refused(refusalFor(permission))
}

const blank = z.literal('').transform(() => null)
const fields = z.object({
  name: z.string().trim().min(2, 'Enter the customer’s name.').max(100, 'Use 100 characters or fewer.'),
  mobile: z.string().trim().max(20).optional().default(''),
  email: z.string().trim().toLowerCase().max(254).email('Enter a valid email address.').or(blank).optional().default(null),
  order: z.string().trim().toUpperCase().max(20).optional().default(''),
  channel: z.enum(COMPLAINT_CHANNELS.map((c) => c.value) as [string, ...string[]], { message: 'Choose how the complaint was received.' }),
  received: z.string(),
  words: z.string().trim().min(3, 'Enter the complaint.').max(8000, 'Use 8,000 characters or fewer.'),
})

type Checked = { ok: true; values: Pick<typeof complaints.$inferInsert, 'name' | 'mobile' | 'email' | 'orderId' | 'channel' | 'words' | 'receivedAt'> } | Extract<AdminResult, { ok: false }>

async function check(tx: Tx, input: z.output<typeof fields>, now: Date): Promise<Checked> {
  const fieldErrors: Record<string, string> = {}
  const mobile = input.mobile ? normaliseMobile(input.mobile) : null
  if (input.mobile && !mobile) fieldErrors.mobile = 'Enter a 10-digit mobile number.'
  if (!input.mobile && !input.email) fieldErrors.mobile = 'Enter a mobile number or an email address, so that the customer can be answered.'
  const receivedAt = istDateTime(input.received)
  if (!receivedAt) fieldErrors.received = 'Enter the date and time.'
  else if (receivedAt.getTime() > now.getTime() + 60_000) fieldErrors.received = 'The date and time cannot be in the future.'
  let orderId: string | null = null
  if (input.order) {
    const [order] = isOrderNumber(input.order) ? await tx.select({ id: orders.id }).from(orders).where(eq(orders.number, input.order)) : []
    if (order) orderId = order.id
    else fieldErrors.order = 'This order could not be found.'
  }
  if (Object.keys(fieldErrors).length) return { ok: false, message: CHECK, fieldErrors }
  return { ok: true, values: { name: input.name, mobile, email: input.email, orderId, channel: input.channel, words: input.words, receivedAt: receivedAt! } }
}

type Complaint = typeof complaints.$inferSelect

/**
 * Tells the customer the reference number, the day of the answer and, by email, the complaint as recorded.
 * Recorded or acknowledged late, when that day has gone, it names no day. Answers what staff are told of it.
 */
async function sendAcknowledgement(tx: Tx, c: Complaint): Promise<string> {
  const due = answerDue(c)
  await sendComplaintAcknowledged(c, { answerBy: due && formatFullDate(due), words: c.words }, tx)
  const facts = ['the reference number', ...(due ? ['the date of the answer'] : [])]
  return customerTold(complaintReach(c, await getSettings()), facts, facts, 'complaint')
}

async function acknowledge(tx: Tx, actor: Actor, c: Complaint): Promise<string> {
  await tx.update(complaints).set({ acknowledgedAt: sql`now()` }).where(eq(complaints.id, c.id))
  const told = await sendAcknowledgement(tx, c)
  await recordAction(tx, actor, 'complaint.acknowledged', 'complaint', c.number)
  return told
}

/** Records a complaint as it arrived, with its reference number, and acknowledges it when asked (`acknowledge`). */
export async function recordComplaint(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult<{ number?: string }>> {
  const no = denied(actor, 'complaints.record')
  if (no) return no
  const parsed = fields.extend({ acknowledge: z.literal('on').optional() }).safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transactOnce(raw, parsed.data, async (tx): Promise<AdminResult<{ number?: string }>> => {
    const checked = await check(tx, parsed.data, now)
    if (!checked.ok) return checked
    const [{ n }] = (await tx.execute(sql`select nextval('complaint_number_seq')::int as n`)) as unknown as [{ n: number }]
    const [made] = await tx.insert(complaints).values({ ...checked.values, number: complaintNumberFor(n), createdBy: actor.id }).returning()
    await recordAction(tx, actor, 'complaint.recorded', 'complaint', made!.number)
    if (parsed.data.acknowledge) await acknowledge(tx, actor, made!)
    return { ok: true, message: `Complaint ${made!.number} recorded.`, number: made!.number }
  })
}

/** Locks an unanswered complaint for a change. */
async function open(tx: Tx, number: unknown): Promise<{ ok: true; complaint: Complaint } | Extract<AdminResult, { ok: false }>> {
  const [complaint] = isComplaintNumber(number) ? await tx.select().from(complaints).where(eq(complaints.number, number)).for('update') : []
  if (!complaint) return refused(NOT_FOUND)
  if (complaint.answeredAt) return refused('This complaint has already been answered.')
  return { ok: true, complaint }
}

/** Whether an acknowledgement told the customer something else, or went elsewhere: the one address a complaint's messages go to, and the day of the answer, unless the new one has gone. */
function acknowledgedOtherwise(before: Complaint, now: Complaint): boolean {
  const due = answerDue(now)
  return (now.email ?? now.mobile) !== (before.email ?? before.mobile) || (due !== null && istDay(due) !== istDay(answerBy(before.receivedAt)))
}

/**
 * Corrects the details of a complaint not yet answered. One already acknowledged is acknowledged again when
 * its messages now go to another address, where the customer has not had the reference number, or when the
 * day of the answer moves with the time it was received, as the customer was promised another.
 */
export async function updateComplaint(actor: Actor, raw: unknown, now = new Date()): Promise<AdminResult> {
  const no = denied(actor, 'complaints.record')
  if (no) return no
  const parsed = fields.extend({ number: z.string(), /** What the form was opened with (complaintSeen): the office's own form always sends it. */ seen: z.string().optional() }).safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transact(async (tx): Promise<AdminResult> => {
    const found = await open(tx, parsed.data.number)
    if (!found.ok) return found
    const { complaint } = found
    const { seen } = parsed.data
    if (seen !== undefined) {
      const [order] = complaint.orderId ? await tx.select({ number: orders.number }).from(orders).where(eq(orders.id, complaint.orderId)) : []
      if (seen !== complaintSeen({ ...complaint, orderNumber: order?.number ?? null })) return changedSince(tx, actor, 'complaint', complaint.number, ['complaint.updated'])
    }
    const checked = await check(tx, parsed.data, now)
    if (!checked.ok) return checked
    const [saved] = await tx.update(complaints).set(checked.values).where(eq(complaints.id, complaint.id)).returning()
    await recordAction(tx, actor, 'complaint.updated', 'complaint', complaint.number)
    if (!complaint.acknowledgedAt || !acknowledgedOtherwise(complaint, saved!)) return { ok: true, message: 'Changes saved.' }
    const told = await sendAcknowledgement(tx, saved!)
    await recordAction(tx, actor, 'complaint.acknowledged_again', 'complaint', complaint.number)
    return { ok: true, message: `Changes saved. ${told}` }
  })
}

export async function acknowledgeComplaint(actor: Actor, raw: { number?: unknown }): Promise<AdminResult> {
  const no = denied(actor, 'complaints.record')
  if (no) return no
  return transact(async (tx): Promise<AdminResult> => {
    const found = await open(tx, raw.number)
    if (!found.ok) return found
    if (found.complaint.acknowledgedAt) return refused('This complaint has already been acknowledged.')
    return { ok: true, message: `Complaint acknowledged. ${await acknowledge(tx, actor, found.complaint)}` }
  })
}

const answerSchema = z.object({ number: z.string(), answer: z.string().trim().min(10, 'Enter the action taken and the reasons.').max(6000, 'Use 6,000 characters or fewer.').refine((text) => !writtenAsLink(text), NO_LINKS_IN_MESSAGES) })

/** The shop's answer, sent to the customer in writing (managers and owners). It closes the complaint. When no message reaches the customer, staff are to send it themselves. */
export async function answerComplaint(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'complaints.answer')
  if (no) return no
  const parsed = answerSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  const { number, answer } = parsed.data
  return transact(async (tx): Promise<AdminResult> => {
    const found = await open(tx, number)
    if (!found.ok) return found
    if (!found.complaint.acknowledgedAt) return refused('Please acknowledge the complaint first, so that the customer has its reference number.')
    await tx.update(complaints).set({ answer, answeredAt: sql`now()` }).where(eq(complaints.id, found.complaint.id))
    await sendComplaintAnswered(found.complaint, { answer }, tx)
    await recordAction(tx, actor, 'complaint.answered', 'complaint', number)
    const reached = isReached(complaintReach(found.complaint, await getSettings()))
    return { ok: true, message: reached ? 'Answer sent to the customer.' : 'Answer recorded. This complaint has no email address. Please send the answer to the customer in writing.' }
  })
}

const noteSchema = z.object({ number: z.string(), body: z.string().trim().min(1, 'Enter a note.').max(1000, 'Use 1,000 characters or fewer.') })

export async function addComplaintNote(actor: Actor, raw: unknown): Promise<AdminResult> {
  const no = denied(actor, 'complaints.record')
  if (no) return no
  const parsed = noteSchema.safeParse(raw)
  if (!parsed.success) return invalid(parsed.error)
  return transactOnce(raw, parsed.data, async (tx): Promise<AdminResult> => {
    const [complaint] = await tx.select({ id: complaints.id }).from(complaints).where(eq(complaints.number, parsed.data.number))
    if (!complaint) return refused(NOT_FOUND)
    await tx.insert(complaintNotes).values({ complaintId: complaint.id, staffId: actor.id, body: parsed.data.body })
    await recordAction(tx, actor, 'complaint.note_added', 'complaint', parsed.data.number)
    return { ok: true, message: 'Note added.' }
  })
}
