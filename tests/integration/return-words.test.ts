import { execSync } from 'node:child_process'
import { asc, eq } from 'drizzle-orm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asBrowser, jar } from './setup'
import { actor, deliver, nextAwb, packAndShip, place, setStock, variant, type Placed } from './office-orders'
import { accountOrder, nothingToReturn, returnNotes } from '@/app/(shop)/account/orders-data'
import { FinishedReturn, ReturnProgress } from '@/app/(shop)/account/ReturnProgress'
import { istDateValue, nextReturnStep } from '@/lib/admin-orders'
import { formatDayMonth } from '@/lib/dates'
import { policiesFromForm, policiesToForm } from '@/lib/site/settings-forms'
import type { PoliciesSettings } from '@/lib/site/settings'
import { listAccountReturns } from '@/server/account'
import { closeReturn, sendBackRefused, sendNewSize } from '@/server/admin/return-changes'
import { getReturnDetail, markExchanged, markPickedUp, markReceived, refundReturn } from '@/server/admin/returns'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import { db } from '@/server/db/client'
import { orders, outbox, rateLimitHits, users } from '@/server/db/schema'
import { getOrderForViewer } from '@/server/orders'
import { getReturnable, requestReturn } from '@/server/returns'
import { signInAs } from '@/server/session'

/*
 * What the customer reads of a return, whatever becomes of its items: its card in the account, the note under the
 * order, its line on the order's page once it has ended, and the message sent when the parcel has been checked.
 */

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})
beforeEach(async () => {
  jar.clear()
  await db.delete(rateLimitHits)
})

/** Saves Settings, Policies as the owner's form does, with some values changed. */
async function savePolicies(change: Partial<PoliciesSettings>) {
  const document = await readDocument('settings.policies')
  const value = policiesFromForm(policiesToForm({ ...(document.published as PoliciesSettings), ...change }))
  const saved = await saveDocument(await actor('owner'), 'settings.policies', value, document.info.version, { publish: true })
  if (!saved.ok) throw new Error(saved.message)
}

function done<T extends { ok: boolean }>(result: T): T {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result
}

/** Words as they are read, without what changes from one run to the next: today, the day a refund is expected by, the return's number. */
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&#x27;/g, '’')
    .replace(/\s+/g, ' ')
    .replaceAll(formatDayMonth(new Date()), '[today]')
    .replace(/by \d{1,2} [A-Z][a-z]+/gi, 'by [day]')
    .replace(/RT-\d+/g, 'RT-0')
    .trim()

/** The return's card in the account: its heading and sentences, then its steps. */
async function card(order: Placed): Promise<{ says: string; steps: string }> {
  const html = await asBrowser(order.browser, async () => renderToStaticMarkup(await ReturnProgress({ ret: (await listAccountReturns())[0]! })))
  const [, heading, body] = html.match(/<h2[^>]*>(.*?)<\/h2><p[^>]*>(.*?)<\/p>/s)!
  const steps = [...html.matchAll(/<li[^>]*>(.*?)<\/li>/gs)].map(([, step]) => words(step!.replace(/<span class="visually-hidden">.*?<\/span>/, '').replaceAll('</span><span', '</span> <span')))
  return { says: `${words(heading!)}: ${words(body!)}`, steps: steps.join(', ') }
}

/** What the order's own pages say of its return: the note under it on the overview, the line once it has ended, and why nothing else can be returned. */
async function onOrder(order: Placed) {
  return asBrowser(order.browser, async () => {
    const [returns, view] = [await listAccountReturns(), (await getOrderForViewer(order.number))!]
    return {
      notes: returnNotes(await accountOrder(view, returns)).join('; '),
      line: words(renderToStaticMarkup(createElement(FinishedReturn, { ret: returns[0]!, free: false }))),
      nothingLeft: nothingToReturn(returns),
    }
  })
}

/** One of a return's items: what the customer asks for, how many are booked, how many the parcel held, and why they are not accepted. */
interface Item {
  wants: 'refund' | 'exchange'
  booked?: number
  came?: number
  refusal?: string
}

const WORN = 'The collar is worn'

/**
 * A return of a Linen Shirt and an Oxford Shirt, asked for by the customer and taken by staff to its end, the new
 * sizes handed over at the pickup or sent after it: what the customer reads once its parcel has been checked, and
 * at the end.
 */
async function story(handover: 'pickup' | 'after', linen: Item, oxford: Item) {
  await savePolicies({ exchangeHandover: handover })
  const items = [linen, oxford]
  const bought = [await variant('the-linen-shirt', 'White', 'M'), await variant('the-oxford-shirt', 'Sky', 'M')]
  for (const size of [...bought, await variant('the-linen-shirt', 'White', 'L'), await variant('the-oxford-shirt', 'Sky', 'L')]) await setStock(size.id, 5)
  const order = await place(bought.map(({ id }, i) => ({ id, quantity: items[i]!.booked ?? 1 })))
  await packAndShip(order.number, nextAwb())
  await deliver(order.number)
  const [user] = await db.insert(users).values({ mobile: order.mobile, email: order.email }).returning()
  await db.update(orders).set({ userId: user!.id }).where(eq(orders.id, order.id))
  const asked = await asBrowser(order.browser, async () => {
    await signInAs(user!.id)
    const info = (await getReturnable(order.number))!
    const wants = { refund: { resolution: 'refund' }, exchange: { resolution: 'exchange', exchangeSize: 'L' } }
    return requestReturn({
      orderNumber: order.number,
      lines: info.lines.map((l, i) => ({ orderLineId: l.orderLineId, quantity: l.quantity, reason: 'Too small', ...wants[items[i]!.wants] })),
      pickupDate: info.pickupDates[0],
      refundTo: 'original',
    })
  })
  if (!asked.ok) throw new Error(asked.message)

  const number = asked.returnNumber
  const [neha, arjun] = [await actor('assistant'), await actor('manager')]
  const detail = async () => (await getReturnDetail(number))!
  done(await markPickedUp(neha, { number }))
  const lines = (await detail()).lines.map((l, i) => {
    const { booked = 1, came = booked, refusal } = items[i]!
    return { id: l.id, received: came, restock: false, accepted: !refusal, refusal }
  })
  done(await markReceived(neha, { number, lines }))
  const checked = await card(order)
  for (;;) {
    const { ret, lines: now } = await detail()
    const step = nextReturnStep({ ...ret, lines: now })
    if (step === 'send_new_size') done(await sendNewSize(neha, { number, carrier: 'Delhivery', awb: 'NEW123456', sentOn: istDateValue(new Date()) }))
    else if (step === 'refund') done(await refundReturn(arjun, { number, amount: String(ret.refundAmount / 100), method: 'original' }))
    else if (step === 'send_back') done(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: 'BACK123456' }))
    else if (step === 'exchange') done(await markExchanged(neha, { number }))
    else if (step === 'close') done(await closeReturn(arjun, { number, reason: 'refused' }))
    else break
  }
  const told = await db.select().from(outbox).where(eq(outbox.recipient, order.email)).orderBy(asc(outbox.createdAt))
  const message = told.find((m) => ['return-not-accepted', 'return-received', 'exchange-received'].includes(m.template))!
  const { ret } = await detail()
  return { status: ret.status, checked, message: words(message.body).split(' If you have any questions')[0], end: await card(order), ...(await onOrder(order)) }
}

const came = (wants: Item['wants']): Item => ({ wants })
const missing = (wants: Item['wants']): Item => ({ wants, came: 0 })
const oneOfTwo = (wants: Item['wants']): Item => ({ wants, booked: 2, came: 1 })
const refused = (wants: Item['wants']): Item => ({ wants, refusal: WORN })

const SENT_BACK = 'We could not accept the Linen Shirt: The collar is worn. We dispatched it back to you on [today] with Delhivery, AWB BACK123456.'
const ALL_RETURNED = 'All items in this order have been returned or have a return in progress.'
const ALL_ASKED = 'A return has already been requested for every item in this order.'

describe('a return of which some items are missing or not accepted', () => {
  it.each<[string, Parameters<typeof story>, Partial<Awaited<ReturnType<typeof story>>>]>([
    [
      'an exchange, and one that was not in the parcel',
      ['after', came('exchange'), missing('exchange')],
      {
        status: 'exchanged',
        checked: {
          says: 'We have received your parcel: We have received the Linen Shirt. The parcel did not contain the Oxford Shirt. We will dispatch the Linen Shirt in size L and send you the tracking details.',
          steps: 'Picked up [today], Size L dispatched',
        },
        message: 'We have received and checked your Stitchford exchange RT-0. The parcel did not contain the Oxford Shirt in Sky, size M. We will dispatch the Linen Shirt in size L and send you the tracking details.',
        end: {
          says: 'Your exchange has been dispatched: We have received the Linen Shirt. The parcel did not contain the Oxford Shirt. We dispatched the Linen Shirt in size L on [today] with Delhivery, AWB NEW123456.',
          steps: 'Picked up [today], Size L dispatched [today]',
        },
        notes: 'Linen Shirt exchanged; Oxford Shirt not in the return parcel',
        line: 'Return RT-0: exchange completed for the Linen Shirt. The parcel did not contain the Oxford Shirt.',
      },
    ],
    [
      'two exchanges of which neither is made',
      ['after', refused('exchange'), missing('exchange')],
      {
        status: 'closed',
        checked: {
          says: 'We have checked your return: We have received your parcel. The parcel did not contain the Oxford Shirt. We could not accept the Linen Shirt: The collar is worn.',
          steps: 'Picked up [today], Return received, Sent back to you',
        },
        message:
          'We have received and checked your Stitchford return RT-0. The parcel did not contain the Oxford Shirt in Sky, size M. We could not accept the Linen Shirt in White, size M: The collar is worn. We will send this item back to you and share the tracking details.',
        end: {
          says: `Your item is on its way back to you: The parcel did not contain the Oxford Shirt. ${SENT_BACK}`,
          steps: 'Picked up [today], Return received, Sent back to you [today]',
        },
        notes: 'Linen Shirt not accepted for return; Oxford Shirt not in the return parcel',
        line: `Return RT-0: closed, with no refund due. The parcel did not contain the Oxford Shirt. ${SENT_BACK}`,
        nothingLeft: ALL_ASKED,
      },
    ],
    [
      'a refund, and an exchange that was not in the parcel',
      ['after', came('refund'), missing('exchange')],
      {
        status: 'refunded',
        checked: {
          says: 'We have received your return: We are checking the Linen Shirt and will issue your refund of ₹981.34 to your card ending 1111 within 2 working days of receiving it. The parcel did not contain the Oxford Shirt.',
          steps: 'Picked up [today], Return received, Refund issued, Refund credited Within 5 to 7 working days',
        },
        message:
          'We have received and checked your Stitchford return RT-0. The parcel did not contain the Oxford Shirt in Sky, size M. We will refund ₹981.34 to your card ending 1111 within 5 to 7 working days, and notify you when the refund has been issued.',
        end: {
          says: 'Your refund has been issued: We have refunded ₹981.34 for the Linen Shirt. It will reach your card ending 1111 by [day]. The parcel did not contain the Oxford Shirt.',
          steps: 'Picked up [today], Return received, Refund issued [today], Refund credited by [day]',
        },
        notes: 'Linen Shirt returned; Oxford Shirt not in the return parcel',
        line: 'Return RT-0: ₹981.34 refunded for the Linen Shirt on [today]. The parcel did not contain the Oxford Shirt.',
        nothingLeft: ALL_RETURNED,
      },
    ],
    [
      'a refund for one item of two, and an exchange',
      ['after', oneOfTwo('refund'), came('exchange')],
      {
        status: 'refunded',
        checked: {
          says: 'We have received your return: We are checking the Linen Shirt and will issue your refund of ₹899.50 to your card ending 1111 within 2 working days of receiving it. For the Linen Shirt, we received 1 item instead of 2. We will dispatch the Oxford Shirt in size L and send you the tracking details.',
          steps: 'Picked up [today], Return received, Refund issued, Refund credited Within 5 to 7 working days',
        },
        message:
          'We have received and checked your Stitchford return RT-0. For the Linen Shirt in White, size M, we received 1 item instead of 2. We will refund ₹899.50 to your card ending 1111 within 5 to 7 working days, and notify you when the refund has been issued. We will dispatch the Oxford Shirt in size L and send you the tracking details.',
        end: {
          says: 'Your refund has been issued: We have refunded ₹899.50 for the Linen Shirt. It will reach your card ending 1111 by [day]. For the Linen Shirt, we received 1 item instead of 2. We dispatched the Oxford Shirt in size L on [today] with Delhivery, AWB NEW123456.',
          steps: 'Picked up [today], Return received, Refund issued [today], Refund credited by [day]',
        },
        notes: 'Linen Shirt returned; Oxford Shirt exchanged',
        line: 'Return RT-0: ₹899.50 refunded for the Linen Shirt on [today]. Exchange completed for the Oxford Shirt. For the Linen Shirt, we received 1 item instead of 2.',
      },
    ],
    [
      'an exchange handed over at the pickup, and a refund that was not in the parcel',
      ['pickup', missing('refund'), came('exchange')],
      {
        status: 'exchanged',
        checked: { says: 'We have checked your return: We have received the Oxford Shirt. The parcel did not contain the Linen Shirt.', steps: 'Picked up [today], Return received' },
        message: 'We have received and checked your Stitchford return RT-0. The parcel did not contain the Linen Shirt in White, size M.',
        end: { says: 'Your exchange is complete: We have received the Oxford Shirt. The parcel did not contain the Linen Shirt.', steps: 'Picked up [today], Return received' },
        notes: 'Oxford Shirt exchanged; Linen Shirt not in the return parcel',
        line: 'Return RT-0: exchange completed for the Oxford Shirt. The parcel did not contain the Linen Shirt.',
      },
    ],
    [
      'two exchanges handed over at the pickup, one old item not in the parcel',
      ['pickup', came('exchange'), missing('exchange')],
      {
        status: 'exchanged',
        message: 'We have received and checked your Stitchford exchange RT-0. The parcel did not contain the Oxford Shirt in Sky, size M.',
        end: {
          says: 'We have received your parcel: The courier collected the Linen Shirt on [today] and delivered the new sizes. The parcel did not contain the Oxford Shirt.',
          steps: 'Picked up [today], New sizes delivered At the time of pickup',
        },
        notes: 'Linen Shirt exchanged; Oxford Shirt not in the return parcel',
        line: 'Return RT-0: exchange completed for the Linen Shirt. The parcel did not contain the Oxford Shirt.',
      },
    ],
    [
      'a refund not accepted, and the old item of an exchange handed over at the pickup not in the parcel',
      ['pickup', refused('refund'), missing('exchange')],
      {
        status: 'closed',
        end: {
          says: `Your item is on its way back to you: The parcel did not contain the Oxford Shirt. ${SENT_BACK}`,
          steps: 'Picked up [today], Return received, Sent back to you [today]',
        },
        line: `Return RT-0: closed, with no refund due. The parcel did not contain the Oxford Shirt. ${SENT_BACK}`,
      },
    ],
    [
      'a refund not accepted, and an exchange handed over at the pickup',
      ['pickup', refused('refund'), came('exchange')],
      {
        status: 'exchanged',
        checked: {
          says: 'We have checked your return: We have received the Oxford Shirt. We could not accept the Linen Shirt: The collar is worn.',
          steps: 'Picked up [today], Return received, Sent back to you',
        },
        end: { says: `Your exchange is complete: We have received the Oxford Shirt. ${SENT_BACK}`, steps: 'Picked up [today], Return received, Sent back to you [today]' },
        notes: 'Oxford Shirt exchanged; Linen Shirt not accepted for return',
        line: `Return RT-0: exchange completed for the Oxford Shirt. ${SENT_BACK}`,
        nothingLeft: ALL_ASKED,
      },
    ],
  ])('%s', async (_, items, expected) => {
    expect(await story(...items)).toMatchObject(expected)
  })
})
