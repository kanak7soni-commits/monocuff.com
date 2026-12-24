import { execFileSync } from 'node:child_process'
import { asc, desc, eq, isNull, sql } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { migrationNamed, statementsOf } from './migrations'
import { asBrowser, newBrowser, type Browser } from './setup'
import { saveDocumentAction } from '@/app/actions/admin/site/documents'
import { compose, composeMessage, detailOptions, fieldsOf, MESSAGE_KINDS, withMessage, type MessageSettings } from '@/lib/site/messages'
import { signInStaff } from '@/server/admin/auth'
import { sampleDetails } from '@/server/admin/message-samples'
import { sendingStatus } from '@/server/admin/messages'
import type { StaffRole } from '@/server/admin/permissions'
import { documentHistory, publishDocument, readDocument, restoreDocument, saveDocument } from '@/server/admin/site/documents'
import { draftsWaiting } from '@/server/admin/site/waiting'
import { db } from '@/server/db/client'
import { outbox, rateLimitHits, siteDocuments, staff, staffActions } from '@/server/db/schema'
import * as messages from '@/server/messages'
import { sendDueMessages } from '@/server/send-messages'
import type { MessageSender, OutgoingMessage } from '@/server/senders'
import { sendsMessage } from '@/server/senders/updates'
import { getSettings } from '@/server/site'

/*
 * The owner's words for the shop's messages (the `messages` document; Messages, Wording) against a real
 * database: who saves them and what is refused, what is written and sent with them, the messages switched
 * off, and the samples of the office's preview. What the shop writes while nobody has changed anything
 * is message-words.test.ts.
 */

vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {}, updateTag: () => {}, revalidateTag: () => {}, refresh: () => {}, io: async () => {} }))

const PASSWORD = 'stitchford-office-2026'
const EMAIL: Record<StaffRole, string> = { owner: 'priya@stitchford.com', manager: 'arjun@stitchford.com', assistant: 'neha@stitchford.com' }
const office: Partial<Record<StaffRole, Browser>> = {}

beforeAll(async () => {
  execFileSync('sh', ['-c', 'npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts'], { env: process.env, stdio: 'pipe' })
  await db.delete(rateLimitHits)
  for (const role of ['manager', 'assistant'] as const) {
    const browser = newBrowser()
    expect((await asBrowser(browser, () => signInStaff(EMAIL[role], PASSWORD))).ok).toBe(true)
    office[role] = browser
  }
}, 180_000)

/** Every test starts with nothing changed. */
beforeEach(async () => {
  await db.delete(outbox)
  await db.update(siteDocuments).set({ published: { kinds: {} }, draft: null }).where(eq(siteDocuments.key, 'messages'))
})

async function owner() {
  const [row] = await db.select({ id: staff.id, role: staff.role, name: staff.name }).from(staff).where(eq(staff.email, EMAIL.owner))
  return row!
}
/** Saves the document as the owner. */
async function save(value: unknown) {
  return saveDocument(await owner(), 'messages', value, (await readDocument('messages')).info.version, { publish: true })
}
async function saved(value: MessageSettings) {
  expect(await save(value)).toMatchObject({ ok: true })
}
/** What is stored, as it is, whatever its checks say: words kept from an earlier version of the shop. */
const store = (value: unknown) => db.update(siteDocuments).set({ published: value }).where(eq(siteDocuments.key, 'messages'))
const written = async () => (await db.select().from(outbox).orderBy(asc(outbox.createdAt))).map((m) => ({ channel: m.channel, template: m.template, subject: m.subject, body: m.body }))

const NOTHING: MessageSettings = { kinds: {} }
const ANANYA = { email: 'ananya.rao@gmail.com', mobile: '+919820041873', whatsapp: false, orderNumber: 'SF-0418' }
const PARCEL = { carrier: 'Delhivery', awb: '77312045881', trackingUrl: null, deliveryCode: '4821' }
const DELIVERED = { deliveredOn: 'Thursday 29 October', returnUntil: 'Friday 13 November', returns: { days: 15, fee: 0 }, hasAccount: true }
const RECEIVED = { ...ANANYA, returnNumber: 'RT-0120', newSizes: [], sizesFollow: false, exchangeOnly: false, refund: { amount: 1_598_00, destination: 'your card ending 4417', timing: 'slow' as const }, missing: [], refused: [] }

describe('saving the words', () => {
  const send = (role: StaffRole, value: unknown, version: number) => {
    const form = new FormData()
    for (const [name, field] of Object.entries({ key: 'messages', version: String(version), intent: 'publish', value: JSON.stringify(value) })) form.append(name, field)
    return asBrowser(office[role]!, () => saveDocumentAction(null, form))
  }

  it('is for managers and owners, and keeps only what differs from the starting words', async () => {
    const { info } = await readDocument('messages')
    const value = withMessage(NOTHING, 'order-delivered', { subject: 'Order {{orderNumber}} has arrived', email: undefined, off: false })
    expect(await send('assistant', value, info.version)).toMatchObject({ ok: false })
    expect((await readDocument('messages')).info.version).toBe(info.version)
    expect(await send('manager', value, info.version)).toMatchObject({ ok: true, message: 'Message wording published.' })
    expect((await readDocument('messages')).value).toEqual({ kinds: { 'order-delivered': { subject: 'Order {{orderNumber}} has arrived' } } })
    const [action] = await db.select().from(staffActions).where(eq(staffActions.entityId, 'messages')).orderBy(desc(staffActions.id)).limit(1)
    expect(action).toMatchObject({ action: 'document.published', detail: { changed: ['kinds.order-delivered'] } })
    // Someone who opened the screen before that is asked to look again.
    expect(await send('manager', NOTHING, info.version)).toMatchObject({ ok: false })
  })

  it('refuses a detail the message does not have, one that is missing, and one that would leave a hole where it does not apply', async () => {
    expect(await save(withMessage(NOTHING, 'refund-issued', { email: 'We have refunded order {{orderNumber}}.' }))).toEqual({
      ok: false,
      message: 'Please check the highlighted field. Your changes have not been saved.',
      notes: [],
      fieldErrors: { 'kinds.refund-issued.email': '“Refund amount” must stay in this text. Use Insert a detail to put it back.' },
    })
    const several = withMessage(withMessage({ ...NOTHING, signOff: 'Order {{orderNumber}}' }, 'order-confirmed', { mobile: 'You saved {{discount}} on your order {{orderNumber}}.' }), 'notify-me', { mobile: 'Noted. {{nothing}}' })
    const refusal = await save(several)
    expect(refusal).toMatchObject({ ok: false, message: 'Please check the 3 highlighted fields. Your changes have not been saved.' })
    expect(Object.keys((refusal as { fieldErrors: object }).fieldErrors).sort()).toEqual(['kinds.notify-me.mobile', 'kinds.order-confirmed.mobile', 'signOff'])
    expect((await readDocument('messages')).value).toEqual(NOTHING)
  })

  it('publishes the others when a message kept as switched off is always sent now', async () => {
    await store({ kinds: { 'order-confirmed': { off: true }, 'order-delivered': { off: true } } })
    const { value } = await readDocument('messages')
    await saved(withMessage(value as MessageSettings, 'notify-me', { mobile: 'Noted: {{item}}' }))
    expect((await readDocument('messages')).value).toEqual({ kinds: { 'order-delivered': { off: true }, 'notify-me': { mobile: 'Noted: {{item}}' } } })
  })

  it('keeps every version, to restore as a draft that is checked again as it is published', async () => {
    await saved({ ...NOTHING, signOff: 'Regards,\n{{storeName}}' })
    await saved(NOTHING)
    const [, earlier] = await documentHistory('messages')
    const version = (await readDocument('messages')).info.version
    expect(await restoreDocument(await owner(), 'messages', earlier!.id, version)).toMatchObject({ ok: true })
    const restored = await readDocument('messages')
    expect(restored).toMatchObject({ value: { signOff: 'Regards,\n{{storeName}}' }, published: NOTHING, info: { hasDraft: true } })
    await db.execute(sql`update content_revisions set snapshot = '{"kinds":{},"signOff":"From {{gone}}"}' where id = ${earlier!.id}`)
    expect(await restoreDocument(await owner(), 'messages', earlier!.id, version + 1)).toMatchObject({ ok: true, message: expect.stringContaining('Some details are still needed') })
    expect(await publishDocument(await owner(), 'messages', version + 2)).toMatchObject({ ok: false, fieldErrors: { signOff: expect.stringContaining('“gone” cannot be used in this text.') } })
  })

  it('keeps a draft that nothing is written with, unfinished words included, until it is published', async () => {
    const draft = async (value: unknown) => saveDocument(await owner(), 'messages', value, (await readDocument('messages')).info.version, { publish: false })
    expect(await draft(withMessage(NOTHING, 'order-delivered', { subject: 'It has arrived', email: 'Delivered.', off: true }))).toMatchObject({ ok: true, message: expect.stringContaining('Some details are still needed') })
    expect(await draft(withMessage(NOTHING, 'order-delivered', { subject: 'It has arrived' }))).toMatchObject({ message: 'Message wording draft saved. Publish it to use it in new messages.' })
    await draft(withMessage(NOTHING, 'order-delivered', { subject: 'It has arrived', email: 'Delivered.', off: true }))
    await messages.sendOrderDelivered({ ...ANANYA, ...DELIVERED }, db)
    expect((await written())[0]!.subject).toBe('Your order SF-0418 has been delivered')
    expect(await publishDocument(await owner(), 'messages', (await readDocument('messages')).info.version)).toMatchObject({ ok: false, fieldErrors: { 'kinds.order-delivered.email': expect.stringContaining('“Order number” must stay in this text.') } })

    await draft(withMessage(NOTHING, 'order-delivered', { subject: 'It has arrived' }))
    expect((await draftsWaiting()).map(({ label, officeHref, previewHref }) => ({ label, officeHref, previewHref }))).toContainEqual({ label: 'Message wording', officeHref: '/admin/messages/wording', previewHref: null })
    expect(await publishDocument(await owner(), 'messages', (await readDocument('messages')).info.version)).toMatchObject({ ok: true })
    await db.delete(outbox)
    await messages.sendOrderDelivered({ ...ANANYA, ...DELIVERED }, db)
    expect((await written())[0]!.subject).toBe('It has arrived')
  })
})

describe('the owner’s words', () => {
  it('are what the shop writes, each text on its own', async () => {
    await saved(withMessage(NOTHING, 'order-dispatched', { subject: 'On its way: {{orderNumber}}', mobile: '{{storeName}}: order {{orderNumber}} left with {{courier}} (AWB {{trackingNumber}}).\n{{deliveryCodeSentence}}' }))
    await messages.sendOrderDispatched({ ...ANANYA, ...PARCEL, arrives: null, invoice: null, hasAccount: true })
    const [email, sms] = await written()
    expect(email).toMatchObject({ channel: 'email', template: 'order-dispatched', subject: 'On its way: SF-0418' })
    expect(email!.body).toMatch(/^Your Stitchford order SF-0418 has been dispatched with Delhivery\. Your tracking number \(AWB\) is 77312045881\./)
    expect(sms).toEqual({
      channel: 'sms',
      template: 'order-dispatched',
      subject: null,
      body: 'Stitchford: order SF-0418 left with Delhivery (AWB 77312045881).\nYour delivery code is 4821. Please share it with the courier only at the time of delivery.',
    })
    // The delivery code stays out of the email while a message reaches the mobile number.
    expect(email!.body).not.toContain('4821')
  })

  it('give way to the starting words where they name a detail the shop no longer has', async () => {
    await store({ kinds: { 'order-delivered': { subject: 'Arrived: {{orderNumber}}', email: 'Order {{orderNumber}}: {{gone}}' }, 'a-kind-no-longer-sent': { subject: 'x' } }, signOff: 'From {{gone}}' })
    await messages.sendOrderDelivered({ ...ANANYA, ...DELIVERED }, db)
    const [email] = await written()
    expect(email!.subject).toBe('Arrived: SF-0418')
    expect(email!.body).toMatch(/^Your Stitchford order SF-0418 was delivered on Thursday 29 October\./)
    expect(email!.body).toMatch(/Stitchford customer care$/)
  })

  it('leave no hole where a detail does not apply, in Hindi as well', async () => {
    await saved(withMessage(NOTHING, 'order-confirmed', { mobile: 'धन्यवाद, {{firstName}}। आपका ऑर्डर {{orderNumber}} पक्का हो गया है। आपको {{discount}} की छूट मिली है।' }))
    const order = {
      ...ANANYA,
      name: 'Ananya Rao',
      items: [{ name: 'The Oxford Shirt', colourName: 'Sky', sizeLabel: 'Size M', quantity: 2, unitPrice: 799_00 }],
      address: { fullName: 'Ananya Rao', line1: 'Flat 402, Sea Breeze Apartments', line2: 'Turner Road, Bandra West', city: 'Mumbai', stateName: 'Maharashtra', pin: '400050' },
      total: 1_598_00,
      deliveryFee: 0,
      codFee: 0,
      arrives: 'Thursday 29 October',
      returns: { days: 15, fee: 0 },
    }
    await messages.sendOrderConfirmation(order)
    await messages.sendOrderConfirmation({ ...order, discount: { label: 'Any 2 shirts for ₹1,598', amount: 200_00 } })
    expect((await written()).filter((m) => m.channel === 'sms').map((m) => m.body)).toEqual(['धन्यवाद, Ananya। आपका ऑर्डर SF-0418 पक्का हो गया है।', 'धन्यवाद, Ananya। आपका ऑर्डर SF-0418 पक्का हो गया है। आपको ₹200 की छूट मिली है।'])
  })

  it('tell the return fee where the refund is told, as they are', async () => {
    const booked = withMessage(NOTHING, 'return-scheduled', { mobile: 'Return {{returnNumber}} is booked. {{handoverSentence}}' })
    await saved(withMessage(booked, 'return-refunded', { mobile: 'Return {{returnNumber}}: we have paid {{refundAmount}} to {{refundTo}}.\nRefund: {{refundAmount}}.' }))
    const about = { ...ANANYA, returnNumber: 'RT-0120', returnFee: 100_00 }
    await messages.sendReturnScheduled({ ...about, items: [{ name: 'The Oxford Shirt', colourName: 'Sky', size: 'M' }], refundAmount: 699_00, pickup: null, parcel: { carrier: 'India Post', awb: null } })
    await messages.sendRefundIssued({ ...about, amount: 699_00, destination: 'your UPI account', expectedBy: 'Friday 30 October', dependsOnBank: false })
    expect((await written()).filter((m) => m.channel === 'sms').map((m) => m.body)).toEqual([
      'Return RT-0120 is booked. Your parcel with the Oxford Shirt in Sky, size M, is on its way to us with India Post. The ₹100 return fee will be deducted from your refund.',
      'Return RT-0120: we have paid ₹699, after deducting the ₹100 return fee, to your UPI account.\nRefund: ₹699, after deducting the ₹100 return fee.',
    ])
  })

  it('close every email, those staff write and a test included, and never an SMS', async () => {
    await saved({ ...NOTHING, signOff: 'Regards,\n{{storeName}}, {{carePhone}}' })
    const { phone } = (await getSettings()).contact.clientServices
    await messages.sendSignInCodeByEmail(ANANYA.email, '418207')
    await messages.sendSignInCode(ANANYA.mobile, '418207')
    await messages.sendWritten({ email: ANANYA.email, subject: 'Your order', body: 'We have found your button.' })
    await messages.writeTestEmail(EMAIL.owner)
    const [code, sms, letter, test] = await written()
    for (const email of [code, letter, test]) expect(email!.body.endsWith(`\n\nRegards,\nStitchford, ${phone}`), email!.template).toBe(true)
    expect(letter!.body).toBe(`We have found your button.\n\nRegards,\nStitchford, ${phone}`)
    expect(sms!.body).toBe('418207 is your Stitchford sign-in code. It expires in 10 minutes. Do not share it with anyone.')
  })
})

describe('a message switched off', () => {
  it('is not written, is promised nowhere, and the others are', async () => {
    expect(await sendsMessage('out-for-delivery')).toBe(true)
    expect(await messages.sendOutForDelivery({ ...ANANYA, ...PARCEL, cash: null })).toBe(true)
    await db.delete(outbox)
    await saved(['out-for-delivery', 'order-delivered', 'return-picked-up', 'return-received'].reduce((value, kind) => withMessage(value, kind as 'order-delivered', { off: true }), NOTHING))
    expect(await sendsMessage('out-for-delivery')).toBe(false)
    expect(await messages.sendOutForDelivery({ ...ANANYA, ...PARCEL, cash: null })).toBe(false)
    expect(await messages.sendOrderDelivered({ ...ANANYA, ...DELIVERED })).toBe(false)
    expect(await messages.sendReturnPickedUp(RECEIVED)).toBe(false)
    await messages.sendReturnReceived(RECEIVED)
    expect(await written()).toEqual([])

    // The exchange with nothing left to come, and the return that did not arrive as booked, are messages of their own.
    expect(await messages.sendReturnPickedUp({ ...RECEIVED, newSizes: [{ size: 'L' }], exchangeOnly: true, refund: null })).toBe(true)
    await messages.sendReturnReceived({ ...RECEIVED, refused: [{ name: 'The Oxford Shirt', colourName: 'Sky', size: 'M', reason: 'worn' }] })
    expect((await written()).map((m) => [m.template, m.channel])).toEqual([['return-picked-up', 'email'], ['return-picked-up', 'sms'], ['return-received', 'email'], ['return-received', 'sms']])
  })

  it('is written all the same when it is always sent, whatever is stored', async () => {
    await store({ kinds: { 'sign-in-code': { off: true } } })
    await messages.sendSignInCode(ANANYA.mobile, '418207')
    expect(await written()).toHaveLength(1)
  })
})

describe('how an email leaves', () => {
  /** Sends what waits, and gives back what the service was handed. */
  async function sendWaiting(): Promise<OutgoingMessage[]> {
    const taken: OutgoingMessage[] = []
    const email: MessageSender = {
      service: 'Stand-in',
      channel: 'email',
      async send(message) {
        taken.push(message)
        return { ok: true, reference: 'ref' }
      },
    }
    await db.update(outbox).set({ nextAttemptAt: sql`now()` }).where(isNull(outbox.sentAt))
    await sendDueMessages({ senders: { email } })
    return taken
  }
  async function sent(subject = 'Your order'): Promise<OutgoingMessage> {
    await db.insert(outbox).values({ channel: 'email', recipient: ANANYA.email, template: 'order-confirmed', subject, body: 'Thank you.' })
    return (await sendWaiting())[0]!
  }

  it('always has a subject', async () => {
    // Words kept from before the check: only details, and none applies to the shop's own delivery.
    await store({ kinds: { 'order-dispatched': { subject: 'Track it with {{courierPage}}' } } })
    await messages.sendOrderDispatched({ ...ANANYA, ...PARCEL, carrier: 'Own delivery', awb: null, arrives: null, invoice: null, hasAccount: true })
    expect((await sendWaiting())[0]!.subject).toBe('Your order SF-0418 is on its way')
    const nameless = await sent('')
    expect(nameless.subject).toBe('Stitchford')
    expect(nameless.html).toContain('<title>Stitchford</title>')
  })

  it('offers its own product while that is on sale, whatever other product its words name', async () => {
    const back = (slug: string) => messages.sendBackInStock(db, { contact: ANANYA.email, productName: 'The Oxford Shirt', size: 'M', colourName: null, slug })
    await saved(withMessage(NOTHING, 'back-in-stock', { email: 'See also http://localhost:3000/products/a-shirt-we-archived\n\n{{item}} is back in stock at {{productLink}}' }))
    await back('the-oxford-shirt')
    expect(await sendWaiting()).toHaveLength(1)
    // The other way round: the item is no longer on sale, and the words name one that is.
    await saved(withMessage(NOTHING, 'back-in-stock', { email: 'See also http://localhost:3000/products/the-oxford-shirt\n\n{{item}} is back in stock at {{productLink}}' }))
    await back('a-shirt-we-archived')
    expect(await sendWaiting()).toEqual([])
    expect((await db.select().from(outbox).orderBy(desc(outbox.createdAt)))[0]).toMatchObject({ sentAt: null, problem: 'off-sale', productSlug: 'a-shirt-we-archived' })
  })

  it('knows the product of a message that waited when this was added', async () => {
    await messages.sendBackInStock(db, { contact: ANANYA.email, productName: 'The Oxford Shirt', size: 'M', colourName: null, slug: 'the-oxford-shirt' })
    await db.update(outbox).set({ productSlug: null })
    for (const statement of statementsOf(migrationNamed('waiting_message_products'))) await db.execute(sql.raw(statement))
    expect((await db.select().from(outbox))[0]!.productSlug).toBe('the-oxford-shirt')
  })

  it('names the store and its customer care, with the registered office at the foot, until the owner says otherwise', async () => {
    const { store: shop, contact } = await getSettings()
    const before = await sent()
    expect(before).toMatchObject({ from: { name: shop.name, address: contact.clientServices.email }, replyTo: contact.clientServices.email })
    expect(before.html).toContain(`${contact.legalName}, ${contact.registeredOffice}`)

    await saved({ ...NOTHING, senderName: 'Stitchford orders', replyTo: 'orders@stitchford.com', footer: '{{storeName}}, {{registeredOffice}}. GST registered.' })
    const after = await sent()
    // The address it comes from is the hosting's, and stays.
    expect(after).toMatchObject({ from: { name: 'Stitchford orders', address: contact.clientServices.email }, replyTo: 'orders@stitchford.com' })
    expect(after.html).toContain(`Stitchford, ${contact.registeredOffice}. GST registered.`)
    expect(after.html).not.toContain(contact.legalName)
    expect((await sendingStatus()).channels[0]).toEqual({ channel: 'email', provider: null, name: null, from: null, replyTo: null })
  })
})

describe('the samples of the preview', () => {
  it('show the return fee while the shop charges one', async () => {
    const settings = await getSettings()
    const samples = sampleDetails({ ...settings, policies: { ...settings.policies, returnFee: 100_00 } })
    expect(composeMessage(NOTHING, 'return-scheduled', samples['return-scheduled']).email).toContain('The ₹100 return fee will be deducted from your refund.')
    for (const key of ['return-changed', 'return-picked-up', 'return-received', 'return-not-accepted', 'return-refunded'] as const) {
      expect(composeMessage(NOTHING, key, samples[key]).email, key).toMatch(/₹1,\d98, after deducting the ₹100 return fee,/)
    }
    expect(composeMessage(NOTHING, 'refund-issued', samples['refund-issued']).email).not.toContain('fee')
  })

  it('fill in every detail of every message, as the shop’s settings say them', async () => {
    const settings = await getSettings()
    const samples = sampleDetails(settings)
    const empty: string[] = []
    for (const { key, details } of MESSAGE_KINDS) {
      const sample = samples[key]
      expect(sample, key).toBeDefined()
      empty.push(...details.filter((name) => !sample.email[name]).map((name) => `${key}: ${name}`))
      const { subject, email, mobile } = composeMessage(NOTHING, key, sample)
      for (const text of [subject, email, mobile ?? 'Not sent.']) {
        expect(text, key).not.toMatch(/\{\{|\}\}|undefined|  |\n\n\n| [.,]/)
        expect(text.trim(), key).not.toBe('')
      }
      for (const field of fieldsOf(key)) for (const { token, example } of detailOptions(key, field, sample.email)) expect(compose(token, sample.email).split('\n')[0]!.toLowerCase(), `${key}: ${token}`).toBe(example.replace(/,$/, '').toLowerCase())
    }
    // A return is sampled without a new size, and Delhivery's tracking page has no address in the starting settings.
    expect(empty).toEqual([
      'order-dispatched: courierPage',
      'return-scheduled: newSizeSentence',
      'return-picked-up: andDelivered',
      'return-picked-up: newSizeSentence',
      'return-received: newSizeSentence',
      'return-not-accepted: newSizeSentence',
      'return-new-size-sent: courierLink',
      'return-sent-back: courierLink',
    ])
  })
})
