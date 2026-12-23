import 'server-only'

import { after } from 'next/server'
import { and, asc, count, eq, inArray, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm'
import type { MessageProblem } from '@/lib/admin-messages'
import { endOfDay } from '@/lib/dates'
import { emailHtml } from '@/lib/email-html'
import { messageSender } from '@/lib/site/messages'
import { getProductSlugs } from './catalog'
import { db } from './db/client'
import { outbox } from './db/schema'
import { emailFrom, emailLook } from './email-look'
import { movedSince } from './old-addresses'
import { connectedChannels, senderFor, type SendOutcome, type Senders } from './senders'
import { getMessageSettings, getSettings } from './site'

/*
 * Sending what the shop writes to its customers (the outbox, src/server/messages.ts), through the
 * services connected (src/server/senders):
 *
 *   - A message is tried once the response to the change it reports has gone (`sendAfterResponse`), so
 *     nobody waits for a mail server, and never for a change that was undone: its row does not exist.
 *   - If the service does not answer, or refuses for a reason that is not the message's, it is tried
 *     again: three times within the next few minutes (`AGAIN_MS`), then when the next message is written
 *     and by the scheduled job (/api/cron/expire-orders). Each wait is longer than the last (`WAITS`).
 *   - A service takes only so many messages a second. One that came too fast is not a try: the run waits
 *     as long as it is asked to and goes on, so two hundred back-in-stock messages all leave.
 *   - Never twice: a message is claimed before it is sent (`claimed_until`, in one statement, with the
 *     rows other senders hold skipped), and a service is given the same key until it has refused the
 *     message, so a try whose answer was lost does not reach the customer again.
 *   - Sign-in codes go before everything else, as someone is waiting for them; then the messages tried
 *     least, so one the service cannot take holds up no other.
 *   - Never late: a message a day old is given up (a sign-in code when it has expired, "out for delivery
 *     today" when that day is over), and staff may still send it from the office.
 *   - A message written while no service carried its channel has no next try: connecting one later sends
 *     nothing old. Staff may send it.
 */

type Row = typeof outbox.$inferSelect

/** How long a claim holds: several times what one try can take, in case the server stops during it. */
const CLAIM = sql`now() + interval '5 minutes'`
const unclaimed = or(isNull(outbox.claimedUntil), lte(outbox.claimedUntil, sql`now()`))!
/** Minutes before the next try, by how many there have been. The last repeats. */
const WAITS = [2, 2, 5, 10, 30, 60, 120, 240, 360] as const
/**
 * Trouble at a service is often over in a moment, and the scheduled job may run only once a day: how
 * long the run that follows a response waits before each further try.
 */
const AGAIN_MS = [5_000, 30_000, 120_000] as const
/** How long the run that follows a response goes on; the host may end it sooner, and the next run continues. */
const AFTER_BUDGET_MS = 240_000
/** The longest a run waits for a service that takes only so many messages a second; asked for more, it stops. */
const LONGEST_PAUSE_MS = 10_000
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
/** How long to pause before a message that came too fast goes again (a second, unless the service says); null for any other outcome, or a wait too long for a run. */
function pauseAfter(outcome: SendOutcome): number | null {
  const ms = !outcome.ok && outcome.tooFast ? Math.max(1, outcome.waitSeconds ?? 1) * 1000 : null
  return ms !== null && ms <= LONGEST_PAUSE_MS ? ms : null
}

/** Until when a message is worth sending: a sign-in code until it expires, "out for delivery today" until the end of that day in India, any other for a day. */
const WORTH_UNTIL = sql`(case ${outbox.template}
  when 'sign-in-code' then ${outbox.createdAt} + interval '10 minutes'
  when 'out-for-delivery' then (date_trunc('day', ${outbox.createdAt} at time zone 'Asia/Kolkata') + interval '1 day') at time zone 'Asia/Kolkata'
  else ${outbox.createdAt} + interval '1 day' end)`
function worthUntil({ template, createdAt }: Row): Date {
  if (template === 'out-for-delivery') return endOfDay(createdAt)
  return new Date(createdAt.getTime() + (template === 'sign-in-code' ? 10 * 60_000 : 86_400_000))
}

/** Trouble that is not the message's own: the next one would meet it too. */
const OF_THE_SERVICE: ReadonlySet<MessageProblem> = new Set(['setup', 'quota', 'unavailable'])

const waiting = and(isNull(outbox.sentAt), isNull(outbox.failedAt), isNotNull(outbox.nextAttemptAt))!

export interface SendRun {
  sent: number
  failed: number
  /** Messages still waiting after it, for a next try or because its time had run out. */
  waiting: number
  /** What stopped the run: trouble at the service, which the next message would have met too. */
  trouble: MessageProblem | null
}

export interface SendOptions {
  /** Start no more tries after this long. */
  budgetMs?: number
  /** Send now what is waiting for a later try, whatever the trouble was (the scheduled job, and staff). */
  now?: boolean
  /** Other senders than the shop's, for tests. */
  senders?: Senders
}

/** Writers whose messages are already going to be sent after the response: a change with two hundred messages asks once. */
const asked = new WeakSet<object>()

/**
 * Sends what is due once the response has gone. `writer` is the transaction the message is written in.
 * Outside a request (a script, a test) nothing is planned, and the scheduled job sends it.
 */
export function sendAfterResponse(writer: object | null = null): void {
  if (writer) {
    if (asked.has(writer)) return
    asked.add(writer)
  }
  try {
    after(async () => {
      try {
        let { trouble } = await sendDueMessages({ budgetMs: AFTER_BUDGET_MS })
        for (const wait of AGAIN_MS) {
          if (trouble !== 'unavailable') return
          await pause(wait)
          trouble = (await sendDueMessages({ now: true })).trouble
        }
      } catch (error) {
        console.error('[messages] sending after the response failed', error)
      }
    })
  } catch {
    // `after` works only within a request.
  }
}

/** Sends the messages that are due, sign-in codes first and then those tried least, until none is left, the time is up or the service has trouble. */
export async function sendDueMessages({ budgetMs = 45_000, now = false, senders }: SendOptions = {}): Promise<SendRun> {
  const channels = connectedChannels(senders)
  const run: SendRun = { sent: 0, failed: await giveUpOld(), waiting: 0, trouble: null }
  if (channels.length) {
    const carried = inArray(outbox.channel, channels)
    if (now) await db.update(outbox).set({ nextAttemptAt: sql`now()` }).where(and(waiting, carried))
    const until = Date.now() + budgetMs
    while (Date.now() < until) {
      const row = await claimNext(carried)
      if (!row) break
      const { outcome, state } = await attempt(row, senders)
      if (state === 'sent') run.sent++
      if (state === 'failed') run.failed++
      const wait = pauseAfter(outcome)
      if (wait !== null) {
        await pause(wait)
        continue
      }
      if (!outcome.ok && OF_THE_SERVICE.has(outcome.problem)) {
        run.trouble = outcome.problem
        break
      }
    }
  }
  const [left] = await db.select({ messages: count() }).from(outbox).where(waiting)
  run.waiting = left?.messages ?? 0
  return run
}

/** Takes the next message out of the others' reach, in one statement. */
async function claimNext(carried: SQL): Promise<Row | null> {
  const due = db
    .select({ id: outbox.id })
    .from(outbox)
    .where(and(waiting, unclaimed, carried, lte(outbox.nextAttemptAt, sql`now()`)))
    .orderBy(sql`${outbox.template} <> 'sign-in-code'`, asc(outbox.attempts), asc(outbox.createdAt))
    .limit(1)
    .for('update', { skipLocked: true })
  const [row] = await db
    .update(outbox)
    .set({ claimedUntil: CLAIM, attempts: sql`${outbox.attempts} + 1` })
    .where(eq(outbox.id, sql`(${due})`))
    .returning()
  return row ?? null
}

/** Gives up the messages whose time has gone. Returns how many. */
async function giveUpOld(): Promise<number> {
  const given = await db
    .update(outbox)
    .set({ failedAt: sql`now()`, nextAttemptAt: null, problem: sql`coalesce(${outbox.problem}, 'late')` })
    .where(and(waiting, unclaimed, sql`${WORTH_UNTIL} <= now()`))
    .returning({ id: outbox.id })
  return given.length
}

/**
 * Sends one message now, whatever its age or its last try: staff asked for it in the office. Null when
 * there is nothing to send: it has gone, someone is sending it, or no service carries its channel.
 */
export async function sendMessageNow(id: string, senders?: Senders): Promise<SendOutcome | null> {
  const channels = connectedChannels(senders)
  if (!channels.length) return null
  for (let turn = 1; ; turn++) {
    const [row] = await db
      .update(outbox)
      .set({ failedAt: null, nextAttemptAt: sql`now()`, claimedUntil: CLAIM, attempts: sql`${outbox.attempts} + 1` })
      .where(and(eq(outbox.id, id), isNull(outbox.sentAt), unclaimed, inArray(outbox.channel, channels)))
      .returning()
    if (!row) return null
    const { outcome } = await attempt(row, senders)
    const wait = pauseAfter(outcome)
    if (wait === null || turn === 3) return outcome
    await pause(wait)
  }
}

/** Hands a claimed message to its service and keeps what came of it. */
async function attempt(row: Row, senders?: Senders): Promise<{ outcome: SendOutcome; state: 'sent' | 'waiting' | 'failed' }> {
  const outcome = await handOver(row, senders)
  if (outcome.ok) {
    await db
      .update(outbox)
      .set({ sentAt: sql`now()`, failedAt: null, nextAttemptAt: null, claimedUntil: null, problem: null, problemDetail: null, providerRef: outcome.reference })
      .where(eq(outbox.id, row.id))
    return { outcome, state: 'sent' }
  }
  const { problem, detail } = outcome
  if (pauseAfter(outcome) !== null) {
    // The service did not look at it, so this was not a try: it is due again as it was.
    await db
      .update(outbox)
      .set({ attempts: sql`greatest(${outbox.attempts} - 1, 0)`, claimedUntil: null })
      .where(and(eq(outbox.id, row.id), isNull(outbox.sentAt)))
    return { outcome, state: 'waiting' }
  }
  // What it says and where it goes are the message's own: another try would be refused as well.
  const final = problem === 'address' || problem === 'refused'
  const waitSeconds = Math.ceil(Math.max(outcome.waitSeconds ?? 0, 60 * (WAITS[row.attempts - 1] ?? WAITS.at(-1)!)))
  const tooLate = Date.now() + waitSeconds * 1000 >= worthUntil(row).getTime()
  const failed = final || tooLate
  console.warn(`[messages] a message (${row.template}, ${row.channel}) was not sent: ${problem}${failed ? ', given up' : ''}`)
  await db
    .update(outbox)
    .set({
      failedAt: failed ? sql`now()` : null,
      nextAttemptAt: failed ? null : sql`now() + make_interval(secs => ${waitSeconds})`,
      claimedUntil: null,
      problem,
      problemDetail: detail,
      // With no answer it may have been taken all the same: the next try says it is the same message.
      ...(problem === 'unavailable' ? {} : { sendKey: sql`gen_random_uuid()` }),
    })
    // What has gone stays sent, should a claim have run out and someone else have sent it.
    .where(and(eq(outbox.id, row.id), isNull(outbox.sentAt)))
  return { outcome, state: failed ? 'failed' : 'waiting' }
}

async function handOver(row: Row, senders?: Senders): Promise<SendOutcome> {
  const sender = senderFor(row.channel, senders)
  if (!sender) return { ok: false, problem: 'unavailable', detail: null }
  try {
    if (!(await onSaleStill(row))) return { ok: false, problem: 'off-sale', detail: null }
    const [settings, messages] = await Promise.all([getSettings(), getMessageSettings()])
    const { name, replyTo } = messageSender(messages, settings)
    const email = row.channel === 'email'
    // No email leaves without a subject, whatever it was written with.
    const subject = email ? row.subject?.trim() || settings.store.name : null
    return await sender.send({
      key: row.sendKey,
      to: row.recipient,
      subject,
      text: row.body,
      html: email ? emailHtml({ subject: subject ?? settings.store.name, text: row.body, look: emailLook(settings, messages) }) : null,
      from: { name, address: emailFrom(settings) },
      replyTo,
    })
  } catch (error) {
    console.error(`[messages] a message (${row.template}, ${row.channel}) could not be handed over`, error)
    return { ok: false, problem: 'unavailable', detail: null }
  }
}

/**
 * Whether what a back-in-stock message offers can still be bought: a product archived, or hidden with
 * its category, after the message was written is not offered to anyone (spec/SIDES.md §16). It waits as
 * any other that did not go, and leaves if the product is on sale again within the day. The product is
 * kept with the message, by the web address it had then: its words are the owner's, and may name others.
 * One given another address since is on sale there, and the message's link leads to it.
 */
async function onSaleStill(row: Row): Promise<boolean> {
  if (row.productSlug === null) return true
  const onSale = await getProductSlugs()
  if (onSale.includes(row.productSlug)) return true
  const moved = await movedSince(`/products/${row.productSlug}`, row.createdAt)
  return moved !== null && onSale.includes(moved.slice('/products/'.length))
}
