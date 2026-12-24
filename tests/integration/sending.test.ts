import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { asc, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asBrowser, newBrowser } from './setup'
import { messageState } from '@/lib/admin-messages'
import { addDays, endOfDay } from '@/lib/dates'
import { FORM_KEY } from '@/lib/form-key'
import { signInStaff } from '@/server/admin/auth'
import { sendMessageAgain, sendTestEmail, sendingStatus } from '@/server/admin/messages'
import { changeProductAddress } from '@/server/admin/products'
import { db } from '@/server/db/client'
import { oldAddresses, outbox, products, sentForms, staff, staffActions } from '@/server/db/schema'
import { sendBackInStockRequestConfirmed, sendOutForDelivery, sendSignInCode } from '@/server/messages'
import { sendDueMessages, sendMessageNow } from '@/server/send-messages'
import type { MessageSender, OutgoingMessage, SendOutcome, Senders } from '@/server/senders'

/*
 * Messages leaving the shop (src/server/send-messages.ts) against a real database: sent once, tried
 * again after trouble at the service, given up when they are too old, and sent again by staff. The
 * service is a stand-in: a function here, and for the shop's own configuration a server that answers
 * as Resend does.
 */

const EMAIL = 'ananya.rao@example.in'

beforeAll(() => {
  const env = { ...process.env, SEED_QUIET: '1' }
  execFileSync('npx', ['tsx', 'scripts/migrate.ts'], { env, stdio: 'pipe' })
  execFileSync('npx', ['tsx', 'scripts/seed.ts'], { env, stdio: 'pipe' })
})
beforeEach(() => db.delete(outbox))

/** A service that keeps what it was given and answers as told: `outcome` for each message, taken by default. */
function service(outcome: (message: OutgoingMessage, turn: number) => SendOutcome | Promise<SendOutcome> = () => ({ ok: true, reference: 'ref' })) {
  const taken: OutgoingMessage[] = []
  const email: MessageSender = {
    service: 'Stand-in',
    channel: 'email',
    async send(message) {
      taken.push(message)
      return outcome(message, taken.length)
    },
  }
  return { taken, senders: { email } satisfies Senders }
}

const down: SendOutcome = { ok: false, problem: 'unavailable', detail: 'The connection failed.' }

/** A message as `queue` writes it while its channel has a service. */
async function written(over: Partial<typeof outbox.$inferInsert> = {}) {
  const [row] = await db
    .insert(outbox)
    .values({ channel: 'email', recipient: EMAIL, template: 'order-confirmed', subject: 'Your order SF-0419 is confirmed', body: 'Thank you, Ananya.', nextAttemptAt: sql`now()`, ...over })
    .returning()
  return row!
}
const row = async (id: string) => (await db.select().from(outbox).where(eq(outbox.id, id)))[0]!
const minutesUntil = (date: Date | null) => Math.round((date!.getTime() - Date.now()) / 60_000)

describe('while no service is connected', () => {
  it('keeps every message, unsent, and never sends it when a service is connected later', async () => {
    await sendBackInStockRequestConfirmed(EMAIL, 'The Oxford Shirt', 'M')
    await sendSignInCode('+919820041873', '482913')
    expect(await sendDueMessages()).toEqual({ sent: 0, failed: 0, waiting: 0, trouble: null })
    const kept = await db.select().from(outbox)
    expect(kept.map(messageState)).toEqual(['unsent', 'unsent'])

    const { taken, senders } = service()
    await sendDueMessages({ senders, now: true })
    expect(taken).toHaveLength(0)
  })

  it('says so to staff who try to send one, and in the office’s status', async () => {
    const [priya] = await db.select().from(staff).where(eq(staff.role, 'owner'))
    const message = await written({ nextAttemptAt: null })
    expect(await sendMessageAgain(priya!, message.id)).toEqual({ ok: false, message: 'Email is not connected, so this message cannot be sent.' })
    expect(await sendTestEmail(priya!)).toEqual({ ok: false, message: 'Email is not connected.' })
    expect((await sendingStatus()).channels.map((c) => c.provider)).toEqual([null, null, null])
  })
})

describe('sending what is due', () => {
  it('hands over the words, laid out for a mail program, from the store and with replies to customer care', async () => {
    const { taken, senders } = service()
    const { id, sendKey } = await written()
    expect(await sendDueMessages({ senders })).toEqual({ sent: 1, failed: 0, waiting: 0, trouble: null })
    expect(taken).toHaveLength(1)
    expect(taken[0]).toMatchObject({
      key: sendKey,
      to: EMAIL,
      subject: 'Your order SF-0419 is confirmed',
      text: 'Thank you, Ananya.',
      from: { name: 'Stitchford', address: 'care@stitchford.com' },
      replyTo: 'care@stitchford.com',
    })
    expect(taken[0]!.html).toContain('Thank you, Ananya.')
    expect(await row(id)).toMatchObject({ failedAt: null, nextAttemptAt: null, claimedUntil: null, attempts: 1, problem: null, providerRef: 'ref' })
    expect(messageState(await row(id))).toBe('sent')
    await sendDueMessages({ senders, now: true })
    expect(taken).toHaveLength(1)
  })

  it('leaves the channels no service carries as they are', async () => {
    const { taken, senders } = service()
    const sms = await written({ channel: 'sms', recipient: '+919820041873', subject: null })
    expect(await sendDueMessages({ senders })).toMatchObject({ sent: 0 })
    expect(taken).toHaveLength(0)
    expect((await row(sms.id)).attempts).toBe(0)
  })

  it('sends each message once when several runs work at the same moment', async () => {
    const ids: string[] = []
    for (let i = 0; i < 24; i++) ids.push((await written({ subject: `Order ${i}` })).id)
    const { taken, senders } = service(async () => {
      await new Promise((done) => setTimeout(done, 5))
      return { ok: true, reference: null }
    })
    await Promise.all([sendDueMessages({ senders }), sendDueMessages({ senders, now: true }), sendDueMessages({ senders }), sendDueMessages({ senders, now: true })])
    expect(taken.map((m) => m.subject).sort()).toEqual(ids.map((_, i) => `Order ${i}`).sort())
  })

  it('leaves a message someone is sending to them, staff’s Send again included', async () => {
    const message = await written()
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    const { taken, senders } = service(async () => {
      await held
      return { ok: true, reference: 'first' }
    })
    const first = sendDueMessages({ senders })
    while (!taken.length) await new Promise((done) => setTimeout(done, 5))
    expect(await sendDueMessages({ senders, now: true })).toMatchObject({ sent: 0, waiting: 1 })
    expect(await sendMessageNow(message.id, senders)).toBeNull()
    release()
    expect(await first).toMatchObject({ sent: 1, waiting: 0 })
    expect(taken).toHaveLength(1)
  })

  it('takes up a message whose sender stopped, with the same key, once its claim has run out', async () => {
    const { taken, senders } = service()
    const message = await written({ attempts: 1, claimedUntil: new Date(Date.now() + 60_000) })
    await sendDueMessages({ senders })
    expect(taken).toHaveLength(0)
    await db.update(outbox).set({ claimedUntil: sql`now() - interval '1 second'` }).where(eq(outbox.id, message.id))
    expect(await sendDueMessages({ senders })).toMatchObject({ sent: 1 })
    expect(taken[0]!.key).toBe(message.sendKey)
  })
})

describe('trouble', () => {
  it('stops at a service that does not answer, waits longer each time, and says it is the same message', async () => {
    const { taken, senders } = service((_, turn) => (turn <= 2 ? down : { ok: true, reference: null }))
    const first = await written()
    const second = await written({ subject: 'Your order SF-0420 is confirmed' })
    expect(await sendDueMessages({ senders })).toEqual({ sent: 0, failed: 0, waiting: 2, trouble: 'unavailable' })
    expect(taken).toHaveLength(1)
    const after = await row(first.id)
    expect(after).toMatchObject({ attempts: 1, problem: 'unavailable', problemDetail: 'The connection failed.', sendKey: first.sendKey, claimedUntil: null })
    expect(minutesUntil(after.nextAttemptAt)).toBe(2)
    expect((await row(second.id)).attempts).toBe(0)

    // The next run starts with the message that has not been tried yet, and leaves the other until its time.
    expect(await sendDueMessages({ senders })).toMatchObject({ sent: 0, waiting: 2 })
    expect(taken[1]!.subject).toBe('Your order SF-0420 is confirmed')
    expect(await sendDueMessages({ senders })).toMatchObject({ sent: 0, waiting: 2, trouble: null })
    expect(taken).toHaveLength(2)

    // The scheduled job and staff try them all at once.
    expect(await sendDueMessages({ senders, now: true })).toEqual({ sent: 2, failed: 0, waiting: 0, trouble: null })
    expect(taken.map((m) => m.key).sort()).toEqual([first.sendKey, second.sendKey, first.sendKey, second.sendKey].sort())
  })

  it('waits as long as the service asks, and longer after each try', async () => {
    const { senders } = service(() => ({ ...down, waitSeconds: 1800 }))
    const message = await written()
    await sendDueMessages({ senders })
    expect(minutesUntil((await row(message.id)).nextAttemptAt)).toBe(30)
    const plain = service(() => down)
    for (const minutes of [2, 5, 10, 30]) {
      await sendDueMessages({ senders: plain.senders, now: true })
      expect(minutesUntil((await row(message.id)).nextAttemptAt)).toBe(minutes)
    }
  })

  it('pauses when messages come faster than the service takes them, and goes on until every one has left', async () => {
    const tooFast: SendOutcome = { ok: false, problem: 'unavailable', detail: 'Too many requests.', tooFast: true, waitSeconds: 1 }
    const { taken, senders } = service((_, turn) => (turn % 4 === 0 ? tooFast : { ok: true, reference: null }))
    for (let i = 0; i < 6; i++) await written({ template: 'back-in-stock', subject: `Size ${i}`, body: 'Back in stock.' })
    const code = await written({ template: 'sign-in-code', subject: 'Your sign-in code' })
    const started = Date.now()
    expect(await sendDueMessages({ senders })).toEqual({ sent: 7, failed: 0, waiting: 0, trouble: null })
    expect(Date.now() - started).toBeGreaterThanOrEqual(2000)
    // Whoever waits for a code comes first; each message has left once, and the refusal was no try of its own.
    expect(taken[0]!.key).toBe(code.sendKey)
    expect(taken).toHaveLength(9)
    expect((await db.select().from(outbox)).every((m) => m.sentAt && m.attempts === 1 && m.problem === null)).toBe(true)

    // Staff's Send waits its turn too; a service that asks for a long pause is left alone.
    const one = await written()
    const busy = service((_, turn) => (turn === 1 ? tooFast : { ok: true, reference: 'now' }))
    expect(await sendMessageNow(one.id, busy.senders)).toEqual({ ok: true, reference: 'now' })
    const later = await written()
    const long = service(() => ({ ...tooFast, waitSeconds: 60 }))
    expect(await sendDueMessages({ senders: long.senders })).toEqual({ sent: 0, failed: 0, waiting: 1, trouble: 'unavailable' })
    expect(await row(later.id)).toMatchObject({ attempts: 1, problem: 'unavailable' })
  })

  it('gives up at once what is wrong with a message or its address, and goes on with the others', async () => {
    const { taken, senders } = service((m) => (m.to === 'nobody@' ? { ok: false, problem: 'address', detail: 'Invalid `to` field.' } : { ok: true, reference: null }))
    const wrong = await written({ recipient: 'nobody@' })
    await written()
    expect(await sendDueMessages({ senders })).toEqual({ sent: 1, failed: 1, waiting: 0, trouble: null })
    expect(taken).toHaveLength(2)
    expect(messageState(await row(wrong.id))).toBe('failed')
    expect(await row(wrong.id)).toMatchObject({ problem: 'address', problemDetail: 'Invalid `to` field.', nextAttemptAt: null })
  })

  it('gives a message a new key once the service has refused it: the next try is a new request', async () => {
    const { senders } = service(() => ({ ok: false, problem: 'setup', detail: 'The domain is not verified.' }))
    const message = await written()
    expect(await sendDueMessages({ senders })).toMatchObject({ waiting: 1, trouble: 'setup' })
    expect((await row(message.id)).sendKey).not.toBe(message.sendKey)
  })

  it('never sends a message a day late, nor a sign-in code that has expired', async () => {
    const { taken, senders } = service()
    const old = await written({ createdAt: new Date(Date.now() - 25 * 3_600_000), problem: 'unavailable', problemDetail: 'The connection failed.' })
    const code = await written({ template: 'sign-in-code', createdAt: new Date(Date.now() - 11 * 60_000) })
    const fresh = await written({ createdAt: new Date(Date.now() - 23 * 3_600_000) })
    expect(await sendDueMessages({ senders, now: true })).toMatchObject({ sent: 1, failed: 2, waiting: 0 })
    expect(taken).toHaveLength(1)
    expect(await row(old.id)).toMatchObject({ problem: 'unavailable', sentAt: null })
    expect((await row(code.id)).problem).toBe('late')
    expect((await row(fresh.id)).sentAt).not.toBeNull()
    expect([messageState(await row(old.id)), messageState(await row(code.id))]).toEqual(['failed', 'failed'])
  })

  it('says that a parcel is out for delivery today on that day only', async () => {
    const { taken, senders } = service()
    // The last moment of yesterday in India: less than a day ago, whatever the time is now.
    const yesterday = endOfDay(addDays(new Date(), -1))
    const gone = await written({ template: 'out-for-delivery', subject: 'Yesterday', createdAt: yesterday })
    const shipped = await written({ template: 'order-shipped', subject: 'Dispatched', createdAt: yesterday })
    const today = await written({ template: 'out-for-delivery', subject: 'Today' })
    expect(await sendDueMessages({ senders, now: true })).toMatchObject({ sent: 2, failed: 1, waiting: 0 })
    expect(taken).toHaveLength(2)
    expect(await row(gone.id)).toMatchObject({ problem: 'late', sentAt: null })
    for (const message of [shipped, today]) expect((await row(message.id)).sentAt).not.toBeNull()
  })

  it('gives up a message whose next try would come too late', async () => {
    const { senders } = service(() => down)
    const message = await written({ createdAt: new Date(Date.now() - 23.9 * 3_600_000), attempts: 6 })
    expect(await sendDueMessages({ senders })).toMatchObject({ failed: 1, waiting: 0 })
    expect(messageState(await row(message.id))).toBe('failed')
  })

  it('holds a back-in-stock message while its product is off sale, and lets the others go', async () => {
    const body = (slug: string) => `Size M is back in stock. You can order it at http://localhost:3000/products/${slug}.`
    const held = await written({ template: 'back-in-stock', productSlug: 'the-poplin-shirt', body: body('the-poplin-shirt') })
    const other = await written({ template: 'back-in-stock', productSlug: 'the-oxford-shirt', body: body('the-oxford-shirt') })
    await db.update(products).set({ status: 'archived' }).where(eq(products.slug, 'the-poplin-shirt'))
    const { taken, senders } = service()
    expect(await sendDueMessages({ senders })).toEqual({ sent: 1, failed: 0, waiting: 1, trouble: null })
    expect((await row(other.id)).sentAt).not.toBeNull()
    expect(await row(held.id)).toMatchObject({ sentAt: null, problem: 'off-sale' })
    // On sale again within the day: it goes.
    await db.update(products).set({ status: 'active' }).where(eq(products.slug, 'the-poplin-shirt'))
    expect(await sendDueMessages({ senders, now: true })).toMatchObject({ sent: 1, waiting: 0 })
    expect(taken).toHaveLength(2)
  })

  it('follows a back-in-stock message’s own product to its new web address, and no other product to it', async () => {
    const [manager] = await db.select({ id: staff.id, role: staff.role }).from(staff).where(eq(staff.role, 'manager'))
    const move = async (from: string, to: string) => {
      const [{ version }] = (await db.select({ version: products.version }).from(products).where(eq(products.slug, from))) as [{ version: number }]
      expect(await changeProductAddress(manager!, from, to, version)).toMatchObject({ ok: true })
    }
    const status = (slug: string, to: 'active' | 'archived') => db.update(products).set({ status: to }).where(eq(products.slug, slug))
    const back = (productSlug: string) => written({ template: 'back-in-stock', productSlug, body: `Size M is back in stock. You can order it at http://localhost:3000/products/${productSlug}.` })
    const { taken, senders } = service()

    // Moved twice while it waited: its link leads to where the product is now.
    const message = await back('the-poplin-shirt')
    await move('the-poplin-shirt', 'the-crisp-shirt')
    await move('the-crisp-shirt', 'the-crisp-poplin-shirt')
    await status('the-crisp-poplin-shirt', 'archived')
    expect(await sendDueMessages({ senders, now: true })).toMatchObject({ sent: 0, waiting: 1 })
    expect(await row(message.id)).toMatchObject({ problem: 'off-sale' })
    await status('the-crisp-poplin-shirt', 'active')
    expect(await sendDueMessages({ senders, now: true })).toMatchObject({ sent: 1, waiting: 0 })

    // An address taken over since, by another product, or sent to another by the owner, is not the message's product.
    await db.update(products).set({ slug: 'the-poplin-shirt' }).where(eq(products.slug, 'the-linen-shirt'))
    await status('the-poplin-shirt', 'archived')
    await back('the-poplin-shirt')
    await status('the-denim-shirt', 'archived')
    await db.insert(oldAddresses).values({ path: '/products/the-denim-shirt', target: '/products/the-oxford-shirt', reason: 'added', createdAt: new Date(Date.now() + 1000) })
    await back('the-denim-shirt')
    expect(await sendDueMessages({ senders, now: true })).toMatchObject({ sent: 0, waiting: 2 })
    expect(taken).toHaveLength(1)

    await status('the-poplin-shirt', 'active')
    await status('the-denim-shirt', 'active')
    await db.update(products).set({ slug: 'the-linen-shirt' }).where(eq(products.slug, 'the-poplin-shirt'))
    await move('the-crisp-poplin-shirt', 'the-poplin-shirt')
    await db.delete(oldAddresses)
  })
})

/* ───────────────────────── The shop set up to send ───────────────────────── */

/** The shop's modules as they load with MESSAGE_PROVIDER=resend, talking to a server here that answers as Resend does. */
describe('with emails sent through Resend', () => {
  let server: Server
  let taken: { key: string; body: { to: string[]; subject: string; html: string; from: string } }[] = []
  let answer: { status: number; body: object } = { status: 200, body: { id: 'resend-1' } }
  /** How long the service takes to answer, in milliseconds. */
  let slowly = 0
  let shop: {
    messages: typeof import('@/server/messages')
    sending: typeof import('@/server/send-messages')
    office: typeof import('@/server/admin/messages')
  }
  let priya: typeof staff.$inferSelect
  /** What was asked to run once the response has gone. */
  let later: (() => Promise<void>)[] = []

  beforeAll(async () => {
    server = createServer((request, response) => {
      const parts: Buffer[] = []
      request.on('data', (part: Buffer) => parts.push(part))
      request.on('end', () => {
        taken.push({ key: String(request.headers['idempotency-key']), body: JSON.parse(Buffer.concat(parts).toString()) })
        setTimeout(() => {
          response.writeHead(answer.status, { 'Content-Type': 'application/json' })
          response.end(JSON.stringify(answer.body))
        }, slowly)
      })
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    vi.resetModules()
    vi.stubEnv('MESSAGE_PROVIDER', 'resend')
    vi.stubEnv('RESEND_API_KEY', 're_test_key')
    vi.stubEnv('RESEND_API_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    vi.stubEnv('EMAIL_FROM', 'orders@stitchford.com')
    vi.doMock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: (work: () => Promise<void>) => later.push(work) }))
    shop = { messages: await import('@/server/messages'), sending: await import('@/server/send-messages'), office: await import('@/server/admin/messages') }
    priya = (await db.select().from(staff).where(eq(staff.role, 'owner')))[0]!
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    vi.doUnmock('next/server')
    vi.resetModules()
    await new Promise((done) => server.close(done))
  })
  beforeEach(async () => {
    taken = []
    later = []
    slowly = 0
    answer = { status: 200, body: { id: 'resend-1' } }
    await db.delete(staffActions).where(eq(staffActions.entity, 'message'))
  })

  const logged = async () => (await db.select().from(staffActions).where(eq(staffActions.entity, 'message')).orderBy(asc(staffActions.id))).map((a) => [a.action, a.detail])
  const refusedByService = { status: 403, body: { statusCode: 403, name: 'validation_error', message: 'The stitchford.com domain is not verified.' } }

  it('plans an email when it is written and sends it; an SMS is still only kept', async () => {
    await shop.messages.sendBackInStockRequestConfirmed(EMAIL, 'The Oxford Shirt', 'M')
    await shop.messages.sendSignInCode('+919820041873', '482913')
    expect(await shop.sending.sendDueMessages()).toEqual({ sent: 1, failed: 0, waiting: 0, trouble: null })
    expect(taken).toHaveLength(1)
    expect(taken[0]!.body).toMatchObject({ to: [EMAIL], from: 'Stitchford <orders@stitchford.com>' })
    const states = (await db.select().from(outbox)).map((m) => [m.channel, messageState(m)]).sort()
    expect(states).toEqual([['email', 'sent'], ['sms', 'unsent']])
    expect(await shop.office.sendingStatus()).toEqual({
      channels: [
        { channel: 'email', provider: 'Resend', name: 'Stitchford', from: 'orders@stitchford.com', replyTo: 'care@stitchford.com' },
        { channel: 'sms', provider: null, name: null, from: null, replyTo: null },
        { channel: 'whatsapp', provider: null, name: null, from: null, replyTo: null },
      ],
      held: null,
    })
  })

  it('sends it once the response has gone, and again within minutes while the service does not answer', async () => {
    answer = { status: 503, body: { name: 'service_unavailable', message: 'The API is temporarily unavailable.' } }
    await shop.messages.sendBackInStockRequestConfirmed(EMAIL, 'The Oxford Shirt', 'M')
    expect(later).toHaveLength(1)
    // The service answers again during the second pause; the pauses are not sat through here.
    const pauses: number[] = []
    const timer = globalThis.setTimeout
    const quick = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((work: () => void, ms = 0) => {
      if (![5_000, 30_000, 120_000].includes(ms)) return timer(work, ms)
      if (pauses.push(ms) === 2) answer = { status: 200, body: { id: 'resend-1' } }
      return timer(work, 0)
    }) as typeof setTimeout)
    await later[0]!()
    quick.mockRestore()
    expect(pauses).toEqual([5_000, 30_000])
    expect(taken.map((t) => t.key)).toEqual([taken[0]!.key, taken[0]!.key, taken[0]!.key])
    expect(messageState((await db.select().from(outbox))[0]!)).toBe('sent')
  })

  it('gives the delivery code in the email while no message reaches the mobile number, which otherwise has it alone', async () => {
    const parcel = { email: EMAIL, mobile: '+919820041873', whatsapp: false, orderNumber: 'SF-0419', carrier: 'Delhivery', awb: '77319002304', trackingUrl: null, deliveryCode: '4821', cash: null }
    await shop.messages.sendOutForDelivery(parcel)
    const connected = await db.select().from(outbox).where(eq(outbox.channel, 'email'))
    expect(connected[0]!.body).toContain('Your delivery code is 4821. Please share it with the courier only at the time of delivery.')
    await db.delete(outbox)
    // Before any provider is connected (a trial), the words are those customers will read.
    await sendOutForDelivery(parcel)
    const written = await db.select().from(outbox)
    expect(written.find((m) => m.channel === 'email')!.body).toContain('We have sent your delivery code to your mobile number ending 873.')
    expect(written.find((m) => m.channel === 'email')!.body).not.toContain('4821')
    expect(written.find((m) => m.channel === 'sms')!.body).toContain('4821')
  })

  it('writes nothing for a customer without the address', async () => {
    await shop.messages.sendBackInStockRequestConfirmed('', 'The Oxford Shirt', 'M')
    expect(await db.select().from(outbox)).toHaveLength(0)
  })

  it('sends a failed or never sent message itself, and a sent one again as a copy, once', async () => {
    const earlier = await written({ nextAttemptAt: null, createdAt: new Date(Date.now() - 9 * 86_400_000) })
    expect(await shop.office.sendMessageAgain(priya, earlier.id)).toEqual({ ok: true, message: `Message sent to ${EMAIL}.` })
    expect(messageState(await row(earlier.id))).toBe('sent')
    // Pressed again at once: refused. A minute later it is a copy of its own.
    expect(await shop.office.sendMessageAgain(priya, earlier.id)).toEqual({ ok: false, message: `This message was sent to ${EMAIL} less than a minute ago.` })
    await db.update(outbox).set({ sentAt: new Date(Date.now() - 2 * 60_000) }).where(eq(outbox.id, earlier.id))
    expect(await shop.office.sendMessageAgain(priya, earlier.id)).toMatchObject({ ok: true })
    const all = await db.select().from(outbox)
    expect(all).toHaveLength(2)
    expect(new Set(all.map((m) => m.sendKey)).size).toBe(2)
    expect(taken.map((m) => m.key).sort()).toEqual(all.map((m) => m.sendKey).sort())
    expect(await logged()).toEqual([
      ['message.sent_again', { template: 'order-confirmed', channel: 'email', sent: true }],
      ['message.sent_again', { template: 'order-confirmed', channel: 'email', sent: true }],
    ])
  })

  it('sends one copy for a form sent again after a lost connection, and the answer kept does not name the customer', async () => {
    const { sendMessageAction } = await import('@/app/actions/admin/messages')
    const neha = newBrowser()
    expect(await asBrowser(neha, () => signInStaff('neha@stitchford.com', 'stitchford-office-2026'))).toMatchObject({ ok: true })
    const earlier = await written({ nextAttemptAt: null, sentAt: new Date(Date.now() - 3_600_000), createdAt: new Date(Date.now() - 3_600_000) })
    const form = new FormData()
    form.set('id', earlier.id)
    form.set(FORM_KEY, randomUUID())
    expect(await asBrowser(neha, () => sendMessageAction(null, form))).toEqual({ ok: true, message: `Message sent to ${EMAIL}.` })
    expect(await asBrowser(neha, () => sendMessageAction(null, form))).toEqual({ ok: true, message: 'Already done. The message has been sent.' })
    expect(taken).toHaveLength(1)
    // The answer is kept for a week, and their data may be erased before that.
    expect(await db.select({ answer: sentForms.answer }).from(sentForms)).toEqual([{ answer: { ok: true, message: 'The message has been sent.' } }])
  })

  it('sends one copy when two people press Send again at once, while the service is slow', async () => {
    const earlier = await written({ nextAttemptAt: null, sentAt: new Date(Date.now() - 3_600_000), createdAt: new Date(Date.now() - 3_600_000) })
    slowly = 1_000
    const first = shop.office.sendMessageAgain(priya, earlier.id)
    await new Promise((done) => setTimeout(done, 400))
    expect(await shop.office.sendMessageAgain(priya, earlier.id)).toEqual({ ok: false, message: 'This message is already being sent.' })
    expect(await first).toEqual({ ok: true, message: `Message sent to ${EMAIL}.` })
    expect(await db.select().from(outbox)).toHaveLength(2)
    expect(taken).toHaveLength(1)
  })

  it('tells staff why a message did not go, with the service’s own words', async () => {
    answer = refusedByService
    const old = await written({ nextAttemptAt: null, createdAt: new Date(Date.now() - 9 * 86_400_000) })
    expect(await shop.office.sendMessageAgain(priya, old.id)).toEqual({
      ok: false,
      message: 'Message not sent. The provider did not accept the shop’s account or sending address. The provider replied: “The stitchford.com domain is not verified.”',
    })
    const listed = (await shop.office.listMessages({ state: 'failed' })).rows
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ state: 'failed', canSend: true, problem: 'The provider did not accept the shop’s account or sending address.', problemDetail: 'The stitchford.com domain is not verified.' })
  })

  it('refuses a sign-in code, an SMS and a message that is gone', async () => {
    const code = await written({ template: 'sign-in-code' })
    const sms = await written({ channel: 'sms', recipient: '+919820041873', nextAttemptAt: null })
    expect(await shop.office.sendMessageAgain(priya, code.id)).toEqual({ ok: false, message: 'A sign-in code cannot be sent again. The customer can request a new code.' })
    expect(await shop.office.sendMessageAgain(priya, sms.id)).toEqual({ ok: false, message: 'SMS is not connected, so this message cannot be sent.' })
    expect(await shop.office.sendMessageAgain(priya, '7d0f0f4e-4a55-4a5e-9a0c-1f2f3a4b5c6d')).toMatchObject({ ok: false })
    expect(await shop.office.sendMessageAgain(priya, 'no-such-message')).toMatchObject({ ok: false })
    expect((await shop.office.listMessages()).rows.map((m) => m.canSend)).toEqual([false, false])
    expect(taken).toHaveLength(0)
  })

  it('sends a test email to the member of staff who asks', async () => {
    expect(await shop.office.sendTestEmail(priya)).toEqual({ ok: true, message: `Test email sent to ${priya.email}.` })
    expect(taken[0]!.body).toMatchObject({ to: [priya.email], subject: 'Test email from Stitchford' })
    expect(await logged()).toEqual([['message.test_sent', { sent: true }]])
    answer = refusedByService
    expect(await shop.office.sendTestEmail(priya)).toMatchObject({ ok: false, message: expect.stringContaining('Test email not sent.') })
  })

  it('sends what is waiting when staff say so, and says what still waits', async () => {
    answer = { status: 503, body: { name: 'service_unavailable', message: 'The API is temporarily unavailable.' } }
    for (let i = 0; i < 3; i++) await written()
    // Just written, and not tried yet: nothing to tell staff.
    expect((await shop.office.sendingStatus()).held).toBeNull()
    await shop.sending.sendDueMessages()
    expect((await shop.office.sendingStatus()).held).toEqual({ messages: 1, problem: 'The provider did not respond.' })
    expect(await shop.office.sendWaitingMessages(priya)).toEqual({ ok: false, message: 'The provider did not respond. 3 messages still waiting.' })
    answer = { status: 200, body: { id: 'resend-2' } }
    expect(await shop.office.sendWaitingMessages(priya)).toEqual({ ok: true, message: '3 messages sent.' })
    expect(await shop.office.sendWaitingMessages(priya)).toEqual({ ok: true, message: 'No messages were waiting.' })
  })
})
