import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, ne, sql } from 'drizzle-orm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readPage } from './customer-pages'
import { asBrowser, jar, newBrowser } from './setup'
import { actor, contact, deliver, nextAwb, orderOf, packAndShip, place, rowsOf, setStock, stockOf, variant, type Placed } from './office-orders'
import { wordsOf } from './page-words'
import OfficeReturnPage from '@/app/(admin)/admin/(office)/returns/[number]/page'
import { PickupActions, ReturnActions } from '@/app/(admin)/admin/(office)/returns/[number]/parts'
import PackingSlipsPage from '@/app/(admin)/admin/(print)/orders/packing-slips/page'
import InvoicePage from '@/app/(print)/invoice/[number]/page'
import { accountOrder, isActiveReturn, nothingToReturn, returnNotes } from '@/app/(shop)/account/orders-data'
import AccountPage from '@/app/(shop)/account/page'
import OrderPage from '@/app/(shop)/account/orders/[number]/page'
import ReturnPage from '@/app/(shop)/account/orders/[number]/return/page'
import { FinishedReturn, ReturnProgress } from '@/app/(shop)/account/ReturnProgress'
import { istDateTimeValue, istDateValue, nextReturnStep, returnOutcome } from '@/lib/admin-orders'
import { addDays, formatDate, formatDayMonth } from '@/lib/dates'
import { formatINR, type Paise } from '@/lib/money'
import { policiesFromForm, policiesToForm } from '@/lib/site/settings-forms'
import type { PoliciesSettings } from '@/lib/site/settings'
import { listAccountReturns } from '@/server/account'
import { signInStaff } from '@/server/admin/auth'
import { createOrder } from '@/server/admin/new-order'
import { exportReturns } from '@/server/admin/order-export'
import { cancelOrder, markDelivered } from '@/server/admin/orders'
import { issueRefund, listRefunds, payRefund } from '@/server/admin/refunds'
import { bookReturn, changeReturnItem, closeReturn, getBookable, sendBackRefused, sendNewSize } from '@/server/admin/return-changes'
import { cancelReturn, getReturnDetail, listReturns, markExchanged, markPickedUp, markReceived, refundReturn } from '@/server/admin/returns'
import { readDocument, saveDocument } from '@/server/admin/site/documents'
import { db } from '@/server/db/client'
import { orderLines, outbox, products, rateLimitHits, returns, shipments, users, variants } from '@/server/db/schema'
import { getOrderForViewer } from '@/server/orders'
import { getReturnable, requestReturn, returnsCloseOn } from '@/server/returns'
import { signInAs } from '@/server/session'
import { getMessageSettings, getSettings } from '@/server/site'
import { trackOrder } from '@/server/track'

/*
 * What the customer reads of a return, whatever becomes of its items: its card in the account, the note under the
 * order, its line on the order's page once it has ended, and the messages about it; how to ask for one, where it is
 * arranged with customer care; and what is said of a refund paid in cash.
 */

// The pages are drawn without a request, which they would wait for.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }) }))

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

function done<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result as Extract<T, { ok: true }>
}

/** Words as they are read, without what changes from one run to the next: today, the day of a pickup or a refund, the return's number. */
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&#x27;/g, '’')
    .replace(/\s+/g, ' ')
    .replaceAll(formatDayMonth(new Date()), '[today]')
    .replace(/\b(by|on) (?:[A-Z][a-z]+day )?\d{1,2} [A-Z][a-z]+(?: \d{4})?/gi, '$1 [day]')
    .replace(/RT-\d+/g, 'RT-0')
    .trim()

/** Opens an account with an order's mobile number and signs in to it in the browser it was placed in: the order joins it. */
async function openAccount({ mobile, email, browser }: Pick<Placed, 'mobile' | 'email' | 'browser'>) {
  const [user] = await db.insert(users).values({ mobile, email }).returning()
  await asBrowser(browser, () => signInAs(user!.id))
}

/** One of an order's pages, as its customer reads it. */
const page = async (...page: Parameters<typeof readPage>) => words(await readPage(...page))

/** A return's page in the office, as a manager reads it. */
async function officePage(number: string) {
  const browser = newBrowser()
  done(await asBrowser(browser, () => signInStaff('arjun@stitchford.com', 'stitchford-office-2026')))
  return page({ number, browser }, OfficeReturnPage)
}

/** Its steps there with the words of their dialogs, which the page draws once they are opened. */
async function officeSteps(number: string) {
  const [detail, settings, messages] = [await detailOf(number), await getSettings(), await getMessageSettings()]
  const props = { detail, settings, now: new Date() }
  return [ReturnActions({ ...props, role: 'manager', messages }), PickupActions(props)].map(wordsOf).join('')
}

/** The return's card in the account: its heading and sentences, then its steps. */
async function card(order: Pick<Placed, 'browser'>): Promise<{ says: string; steps: string }> {
  const html = await asBrowser(order.browser, async () => renderToStaticMarkup(await ReturnProgress({ ret: (await listAccountReturns())[0]! })))
  const [, heading, body] = html.match(/<h2[^>]*>(.*?)<\/h2><p[^>]*>(.*?)<\/p>/s)!
  const steps = [...html.matchAll(/<li[^>]*>(.*?)<\/li>/gs)].map(([, step]) => words(step!.replace(/<span class="visually-hidden">.*?<\/span>/, '').replaceAll('</span><span', '</span> <span')))
  return { says: `${words(heading!)}: ${words(body!)}`, steps: steps.join(', ') }
}

/** What the order's own pages say of its return: the note under it on the overview, the line once it has ended, and why nothing else can be returned. */
async function onOrder(order: Pick<Placed, 'number' | 'browser'>) {
  return asBrowser(order.browser, async () => {
    const [returns, view] = [await listAccountReturns(), (await getOrderForViewer(order.number))!]
    return {
      notes: returnNotes(await accountOrder(view, returns)).join('; '),
      line: words(renderToStaticMarkup(createElement(FinishedReturn, { ret: returns[0]!, free: false }))),
      nothingLeft: words(nothingToReturn(returns, returnsCloseOn(view)!, new Date())),
    }
  })
}

/** The items the account still offers to take back. */
const offered = ({ number, browser }: Pick<Placed, 'number' | 'browser'>) =>
  asBrowser(browser, async () => (await accountOrder((await getOrderForViewer(number))!, await listAccountReturns())).returnable.map((l) => l.name))

/** One of a return's items: what the customer asks for, how many are booked, how many the parcel held, and why they are not accepted. */
interface Item {
  wants: 'refund' | 'exchange'
  booked?: number
  came?: number
  refusal?: string
}

const WORN = 'The collar is worn'

type Items = readonly [linen: Item, oxford: Item]

/** An order of a Linen Shirt and an Oxford Shirt is delivered to a customer with an account, who asks for a return of both. */
async function request(items: Items, policies: Partial<PoliciesSettings>): Promise<{ order: Placed; number: string }> {
  await savePolicies({ returnFee: 0, ...policies })
  const bought = [await variant('the-linen-shirt', 'White', 'M'), await variant('the-oxford-shirt', 'Sky', 'M')]
  for (const size of [...bought, await variant('the-linen-shirt', 'White', 'L'), await variant('the-oxford-shirt', 'Sky', 'L')]) await setStock(size.id, 5)
  const order = await place(bought.map(({ id }, i) => ({ id, quantity: items[i]!.booked ?? 1 })))
  await packAndShip(order.number, nextAwb())
  await deliver(order.number)
  await openAccount(order)
  return { order, number: await ask(order, items.map((item) => item.wants)) }
}

/** The customer asks for a return of an order's items, each as it is wanted: null for one that is kept, and `most` of each. Its number. */
async function ask(order: Placed, wants: readonly (Item['wants'] | null)[], most = Infinity): Promise<string> {
  const outcome = { refund: { resolution: 'refund' }, exchange: { resolution: 'exchange', exchangeSize: 'L' } }
  const asked = await asBrowser(order.browser, async () => {
    const info = (await getReturnable(order.number))!
    return requestReturn({
      orderNumber: order.number,
      lines: info.lines.flatMap((l, i) => (wants[i] ? [{ orderLineId: l.orderLineId, quantity: Math.min(l.quantity, most), reason: 'Too small', ...outcome[wants[i]] }] : [])),
      pickupDate: info.pickupDates[0],
      refundTo: 'original',
    })
  })
  return done(asked).returnNumber
}

/** As if the order had been delivered, and all that went before it had happened, so many days earlier. */
async function deliveredEarlier(order: Pick<Placed, 'id'>, days: number) {
  const events = sql`(select jsonb_agg(jsonb_set(e, '{at}', to_jsonb((e->>'at')::timestamptz - ${`${days} days`}::interval)) order by nr) from jsonb_array_elements(${shipments.events}) with ordinality as t(e, nr))`
  await db.update(shipments).set({ events }).where(eq(shipments.orderId, order.id))
}

const detailOf = async (number: string) => (await getReturnDetail(number))!

/** The courier has collected the parcel, and staff check what is in it. */
async function check(number: string, items: readonly Item[]) {
  const lines = (await detailOf(number)).lines.map((l, i) => {
    const { booked = 1, came = booked, refusal } = items[i]!
    return { id: l.id, received: came, restock: false, accepted: !refusal, refusal }
  })
  done(await markReceived(await actor('assistant'), { number, lines }))
}

/** Each step the office is asked for next, to the end; `amount` is refunded in place of what is due. */
async function finish(number: string, { amount, lowerBecause }: { amount?: Paise; lowerBecause?: string } = {}) {
  const [neha, arjun] = [await actor('assistant'), await actor('manager')]
  for (;;) {
    const { ret, lines } = await detailOf(number)
    const step = nextReturnStep({ ...ret, lines })
    if (step === 'send_new_size') done(await sendNewSize(neha, { number, carrier: 'Delhivery', awb: 'NEW123456', sentOn: istDateValue(new Date()) }))
    else if (step === 'refund') done(await refundReturn(arjun, { number, amount: String((amount ?? ret.refundAmount) / 100), method: 'original', lowerBecause }))
    else if (step === 'send_back') done(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: 'BACK123456' }))
    else if (step === 'exchange') done(await markExchanged(neha, { number }))
    else if (step === 'close') done(await closeReturn(arjun, { number, reason: 'refused' }))
    else return
  }
}

/** The latest email of each kind to the customer, without its closing lines. */
async function told(order: Pick<Placed, 'email'>): Promise<Record<string, string>> {
  const sent = await db.select().from(outbox).where(eq(outbox.recipient, order.email)).orderBy(asc(outbox.createdAt))
  return Object.fromEntries(sent.map((m) => [m.template, words(m.body).split(' If you have any questions')[0]!]))
}

/**
 * A return of both items, taken by staff to its end, the new sizes handed over at the pickup or sent after it: what
 * the customer reads once its parcel has been checked, and at the end.
 */
async function story(exchangeHandover: 'pickup' | 'after', ...items: Items) {
  const { order, number } = await request(items, { exchangeHandover })
  done(await markPickedUp(await actor('assistant'), { number }))
  await check(number, items)
  const checked = await card(order)
  await finish(number)
  const messages = await told(order)
  const { ret } = await detailOf(number)
  return {
    status: ret.status,
    checked,
    message: messages['return-not-accepted'] ?? messages['return-received'] ?? messages['exchange-received'],
    end: await card(order),
    ...(await onOrder(order)),
  }
}

const came = (wants: Item['wants']): Item => ({ wants })
const missing = (wants: Item['wants']): Item => ({ wants, came: 0 })
const oneOfTwo = (wants: Item['wants']): Item => ({ wants, booked: 2, came: 1 })
const refused = (wants: Item['wants']): Item => ({ wants, refusal: WORN })

const SENT_BACK = 'We could not accept the Linen Shirt: The collar is worn. We dispatched it back to you on [today] with Delhivery, AWB BACK123456.'
const ALL_RETURNED = 'All items in this order have been returned or have a return in progress.'
const ALL_ASKED = 'A return has already been requested for every item in this order.'
const NEW_SIZE = 'If the new size does not fit, please contact customer care by [day], and we will arrange its return.'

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
          steps: 'Picked up [today], Return received, Refund issued [today], Refund credited By [day]',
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
          says: 'We have received your return: We are checking the Linen Shirt (quantity 1 of 2) and will issue your refund of ₹899.50 to your card ending 1111 within 2 working days of receiving it. For the Linen Shirt, we received 1 item instead of 2. We will dispatch the Oxford Shirt in size L and send you the tracking details.',
          steps: 'Picked up [today], Return received, Refund issued, Refund credited Within 5 to 7 working days',
        },
        message:
          'We have received and checked your Stitchford return RT-0. For the Linen Shirt in White, size M, we received 1 item instead of 2. We will refund ₹899.50 to your card ending 1111 within 5 to 7 working days, and notify you when the refund has been issued. We will dispatch the Oxford Shirt in size L and send you the tracking details.',
        end: {
          says: 'Your refund has been issued: We have refunded ₹899.50 for the Linen Shirt (quantity 1 of 2). It will reach your card ending 1111 by [day]. For the Linen Shirt, we received 1 item instead of 2. We dispatched the Oxford Shirt in size L on [today] with Delhivery, AWB NEW123456.',
          steps: 'Picked up [today], Return received, Refund issued [today], Refund credited By [day]',
        },
        notes: 'Linen Shirt (quantity 1 of 2) returned; Oxford Shirt exchanged',
        line: 'Return RT-0: ₹899.50 refunded for the Linen Shirt (quantity 1 of 2) on [today]. Exchange completed for the Oxford Shirt. For the Linen Shirt, we received 1 item instead of 2.',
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
          says: 'We have received your parcel: The courier collected the Linen Shirt on [today] and delivered your new sizes. The parcel did not contain the Oxford Shirt.',
          steps: 'Picked up [today], New sizes delivered At the time of pickup',
        },
        // Its new size was given: the exchange is made, though the old item did not come.
        notes: 'Linen Shirt and Oxford Shirt exchanged; Oxford Shirt not in the return parcel',
        line: 'Return RT-0: exchange completed for the Linen Shirt and the Oxford Shirt. The parcel did not contain the Oxford Shirt.',
      },
    ],
    [
      'a refund not accepted, and the old item of an exchange handed over at the pickup not in the parcel',
      ['pickup', refused('refund'), missing('exchange')],
      {
        status: 'exchanged',
        checked: {
          says: 'We have checked your return: We have received your parcel. The parcel did not contain the Oxford Shirt. We could not accept the Linen Shirt: The collar is worn.',
          steps: 'Picked up [today], Return received, Sent back to you',
        },
        end: {
          says: `We have received your parcel: The parcel did not contain the Oxford Shirt. ${SENT_BACK}`,
          steps: 'Picked up [today], Return received, Sent back to you [today]',
        },
        notes: 'Oxford Shirt exchanged; Linen Shirt not accepted for return; Oxford Shirt not in the return parcel',
        line: `Return RT-0: exchange completed for the Oxford Shirt. The parcel did not contain the Oxford Shirt. ${SENT_BACK}`,
        nothingLeft: `${ALL_ASKED} ${NEW_SIZE}`,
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
        nothingLeft: `${ALL_ASKED} ${NEW_SIZE}`,
      },
    ],
    [
      'two of an item that are not accepted, and another item that was not in the parcel',
      ['after', { ...refused('refund'), booked: 2 }, missing('refund')],
      {
        status: 'closed',
        checked: {
          says: 'We have checked your return: We have received your parcel. The parcel did not contain the Oxford Shirt. We could not accept the Linen Shirt (quantity 2): The collar is worn.',
          steps: 'Picked up [today], Return received, Sent back to you',
        },
        message:
          'We have received and checked your Stitchford return RT-0. The parcel did not contain the Oxford Shirt in Sky, size M. We could not accept the Linen Shirt in White, size M: The collar is worn. We will send the 2 items back to you and share the tracking details.',
        end: {
          says: 'Your items are on their way back to you: The parcel did not contain the Oxford Shirt. We could not accept the Linen Shirt (quantity 2): The collar is worn. We dispatched the 2 items back to you on [today] with Delhivery, AWB BACK123456.',
          steps: 'Picked up [today], Return received, Sent back to you [today]',
        },
        line: 'Return RT-0: closed, with no refund due. The parcel did not contain the Oxford Shirt. We could not accept the Linen Shirt (quantity 2): The collar is worn. We dispatched the 2 items back to you on [today] with Delhivery, AWB BACK123456.',
      },
    ],
    [
      'two items that are not accepted',
      ['after', refused('refund'), refused('exchange')],
      {
        status: 'closed',
        message:
          'We have received and checked your Stitchford return RT-0. We could not accept the Linen Shirt in White, size M: The collar is worn. We could not accept the Oxford Shirt in Sky, size M: The collar is worn. We will send these items back to you and share the tracking details.',
        end: {
          says: 'Your items are on their way back to you: We could not accept the Linen Shirt: The collar is worn. We could not accept the Oxford Shirt: The collar is worn. We dispatched them back to you on [today] with Delhivery, AWB BACK123456.',
          steps: 'Picked up [today], Return received, Sent back to you [today]',
        },
      },
    ],
    [
      'two exchanges handed over at the pickup, of which nothing was in the parcel',
      ['pickup', missing('exchange'), missing('exchange')],
      {
        status: 'exchanged',
        checked: {
          says: 'We have received your parcel: The courier collected your parcel on [today] and delivered your new sizes. The parcel did not contain the Linen Shirt. The parcel did not contain the Oxford Shirt.',
          steps: 'Picked up [today], New sizes delivered At the time of pickup',
        },
        line: 'Return RT-0: exchange completed for the Linen Shirt and the Oxford Shirt. The parcel did not contain the Linen Shirt. The parcel did not contain the Oxford Shirt.',
        nothingLeft: `${ALL_RETURNED} ${NEW_SIZE}`,
      },
    ],
  ])('%s', async (_, items, expected) => {
    expect(await story(...items)).toMatchObject(expected)
  })

  it('is not recorded as received while nothing has come, unless a new size has gone to the customer already', async () => {
    const NOTHING = { ok: false, message: 'Enter how many items you received. If none have arrived, wait until they do.' }
    const both: Items = [missing('exchange'), missing('refund')]
    /** An empty parcel, as staff record it. */
    const empty = async (number: string) => markReceived(await actor('assistant'), { number, lines: (await detailOf(number)).lines.map((l) => ({ id: l.id, received: 0, restock: false, accepted: true })) })
    const collected = async (exchangeHandover: 'pickup' | 'after') => {
      const { number } = await request(both, { exchangeHandover })
      done(await markPickedUp(await actor('assistant'), { number }))
      return number
    }
    // Handed over at the pickup: whatever became of the parcel, the exchange has been made.
    const atPickup = await collected('pickup')
    expect(await empty(atPickup)).toMatchObject({ ok: true })
    expect((await detailOf(atPickup)).ret.status).toBe('received')
    // To be sent after it: only once it has been.
    const after = await collected('after')
    expect(await empty(after)).toMatchObject(NOTHING)
    expect((await detailOf(after)).ret).toMatchObject({ status: 'picked_up', receivedAt: null })
    done(await sendNewSize(await actor('assistant'), { number: after, carrier: 'Delhivery', awb: 'NEW223456', sentOn: istDateValue(new Date()) }))
    expect(await empty(after)).toMatchObject({ ok: true })
    // Nothing to exchange.
    const { number } = await request([missing('refund'), missing('refund')], {})
    done(await markPickedUp(await actor('assistant'), { number }))
    expect(await empty(number)).toMatchObject(NOTHING)
  })

  it('tells staff that the item of an exchange already made did not come, until the return is completed', async () => {
    const SAID = 'Please contact the customer before you complete the return.'
    const door: Items = [came('refund'), missing('exchange')]
    const atPickup = await request(door, { exchangeHandover: 'pickup' })
    done(await markPickedUp(await actor('assistant'), { number: atPickup.number }))
    expect(await officePage(atPickup.number)).not.toContain('Missing from the parcel.')
    await check(atPickup.number, door)
    expect(await officePage(atPickup.number)).toContain(`Missing from the parcel. The parcel did not contain the Oxford Shirt. The new size has already been delivered at the pickup. ${SAID}`)
    await finish(atPickup.number)
    expect(await officePage(atPickup.number)).not.toContain('Missing from the parcel.')

    // Sent on its own as soon as the courier had collected the parcel.
    const parcel: Items = [came('refund'), oneOfTwo('exchange')]
    const sentAfter = await request(parcel, { exchangeHandover: 'after' })
    done(await markPickedUp(await actor('assistant'), { number: sentAfter.number }))
    done(await sendNewSize(await actor('assistant'), { number: sentAfter.number, carrier: 'Delhivery', awb: 'NEW123457', sentOn: istDateValue(new Date()) }))
    await check(sentAfter.number, parcel)
    expect(await officePage(sentAfter.number)).toContain(`Missing from the parcel. For the Oxford Shirt, we received 1 item instead of 2. The new size has already been sent. ${SAID}`)
  })
})

describe('a return with a fee', () => {
  const FEE = { returnFee: 100_00, exchangeHandover: 'after' as const }
  const BOTH: Items = [came('refund'), came('exchange')]

  it('names the fee with the refund, from the day it is booked to its end', async () => {
    const { order, number } = await request(BOTH, FEE)
    expect((await told(order))['return-scheduled']).toMatch(/The courier will bring the return label\. The ₹100 return fee will be deducted from your refund\. We will dispatch size L once/)
    const booked = await card(order)
    expect(booked.says).toContain('We check returns within 2 working days of receiving them, and will then refund ₹881.34, after deducting the ₹100 return fee, for the Linen Shirt to your card ending 1111.')

    done(await markPickedUp(await actor('assistant'), { number }))
    expect((await told(order))['return-picked-up']).toContain('and then refund ₹881.34, after deducting the ₹100 return fee, to your card ending 1111.')
    await check(number, BOTH)
    expect((await told(order))['return-received']).toContain('We will then refund ₹881.34, after deducting the ₹100 return fee, to your card ending 1111 and notify you')
    expect((await card(order)).says).toContain('will issue your refund of ₹881.34, after deducting the ₹100 return fee, to your card ending 1111 within 2 working days of receiving it.')

    await finish(number)
    expect((await told(order))['return-refunded']).toContain('We have refunded ₹881.34, after deducting the ₹100 return fee, for your Stitchford return RT-0')
    expect((await card(order)).says).toContain('We have refunded ₹881.34, after deducting the ₹100 return fee, for the Linen Shirt. It will reach your card ending 1111 by [day].')
    expect((await onOrder(order)).line).toBe('Return RT-0: ₹881.34 refunded for the Linen Shirt on [today], after deducting the ₹100 return fee. Exchange completed for the Oxford Shirt.')
  })

  it('names it once, with the first of two refunds', async () => {
    const { order, number } = await request(BOTH, FEE)
    const neha = await actor('assistant')
    done(await markPickedUp(neha, { number }))
    await check(number, BOTH)
    // Refunded before its new size was sent, which is then no longer wanted.
    done(await refundReturn(await actor('manager'), { number, amount: '881.34', method: 'original' }))
    const { lines } = await detailOf(number)
    done(await changeReturnItem(neha, { number, lineId: lines[1]!.id, outcome: 'refund' }))
    const before = 'We have already refunded ₹881.34, after deducting the ₹100 return fee, for the Linen Shirt.'
    expect((await told(order))['return-changed']).toContain('We will refund ₹817.66 to your card ending 1111.')
    expect((await card(order)).says).toContain(`We will refund ₹817.66 for the Oxford Shirt to your card ending 1111. ${before}`)
    await finish(number)
    expect((await told(order))['return-refunded']).toContain('We have refunded ₹817.66 for your Stitchford return RT-0')
    expect((await card(order)).says).toContain(`We have refunded ₹817.66 for the Oxford Shirt. It will reach your card ending 1111 by [day]. ${before}`)
  })

  it.each([
    // The Linen Shirt is worth ₹981.34, and ₹881.34 is due for it.
    ['the fee left out and the paise dropped', 981_00, '₹981'],
    ['the paise rounded up', 882_00, '₹882, after deducting the ₹100 return fee,'],
    ['half of the fee left out', 931_34, '₹931.34, after deducting the ₹50 return fee,'],
  ])('names no fee of a few paise when staff round the amount: %s', async (_, amount, refunded) => {
    const { order, number } = await request(BOTH, FEE)
    done(await markPickedUp(await actor('assistant'), { number }))
    await check(number, BOTH)
    await finish(number, { amount })
    expect((await told(order))['return-refunded']).toContain(`We have refunded ${refunded} for your Stitchford return RT-0`)
    expect((await card(order)).says).toContain(`We have refunded ${refunded} for the Linen Shirt.`)
    const [paid, fee = ''] = refunded.split(',')
    expect((await onOrder(order)).line).toBe(`Return RT-0: ${paid} refunded for the Linen Shirt on [today]${fee && `,${fee}`}. Exchange completed for the Oxford Shirt.`)
  })

  it('says nothing of a fee that staff left out, or that was not due', async () => {
    const [refund, fault] = [await request(BOTH, FEE), await request([came('exchange'), came('exchange')], FEE)]
    for (const [{ order, number }, amount] of [[refund, 981_34], [fault, undefined]] as const) {
      done(await markPickedUp(await actor('assistant'), { number }))
      await check(number, BOTH)
      await finish(number, { amount })
      expect((await onOrder(order)).line).not.toContain('fee')
      expect((await card(order)).says).not.toContain('fee')
    }
    expect((await told(refund.order))['return-refunded']).toContain('We have refunded ₹981.34 for your Stitchford return RT-0')
    expect((await told(fault.order))['return-scheduled']).not.toContain('fee')
  })
})

describe('an item to be refunded after the others, for which no refund is made', () => {
  it('is not said to be refunded once the return is closed without one', async () => {
    const items: Items = [came('refund'), came('exchange')]
    const { order, number } = await request(items, { returnFee: 100_00, exchangeHandover: 'after' })
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    done(await markPickedUp(neha, { number }))
    await check(number, items)
    // Refunded before its new size was sent, which is then no longer wanted.
    done(await refundReturn(arjun, { number, amount: '881.34', method: 'original' }))
    done(await changeReturnItem(neha, { number, lineId: (await detailOf(number)).lines[1]!.id, outcome: 'refund' }))
    done(await closeReturn(arjun, { number, reason: 'refunded' }))

    expect((await onOrder(order)).line).toBe('Return RT-0: ₹881.34 refunded for the Linen Shirt on [today], after deducting the ₹100 return fee. No refund was due for the Oxford Shirt.')
    expect((await card(order)).says).toBe(
      'Your refund has been issued: We have refunded ₹881.34, after deducting the ₹100 return fee, for the Linen Shirt. It will reach your card ending 1111 by [day]. No refund was due for the Oxford Shirt.',
    )
    const again = await page(order, ReturnPage)
    expect(again).toContain('White, size M (40) Returned. Refund issued on [today]. Track your refund ₹981.34')
    expect(again).toContain('Sky, size M (40) Returned. No refund was due for this item. View your return ₹817.66')
    const office = await officePage(number)
    expect(office).toMatch(/The Linen Shirt White, .* Outcome Refund ₹981\.34 Received Accepted .* The Oxford Shirt Sky, .* Outcome No refund Received Accepted/)
  })

  it('is not said to be refunded when nothing is left to refund, whatever is changed after it', async () => {
    await savePolicies({ returnFee: 0, exchangeHandover: 'after' })
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const order = await place([await variant('the-linen-shirt', 'White', 'M'), await variant('the-oxford-shirt', 'Sky', 'M'), await variant('the-poplin-shirt', 'White', 'M')])
    for (const [slug, colour] of [['the-oxford-shirt', 'Sky'], ['the-poplin-shirt', 'White']] as const) await setStock((await variant(slug, colour, 'L')).id, 5)
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    const number = await ask(order, ['refund', 'exchange', 'exchange'])
    done(await markPickedUp(neha, { number }))
    await check(number, [came('refund'), came('exchange'), came('exchange')])
    const { refundAmount } = (await detailOf(number)).ret
    done(await refundReturn(arjun, { number, amount: String(refundAmount / 100), method: 'original' }))
    done(await issueRefund(arjun, { number: order.number, amount: String((order.total - refundAmount) / 100), reason: 'goodwill', method: 'original' }))
    const refunded = `Your refund has been issued: We have refunded ${formatINR(refundAmount)} for the Linen Shirt. It will reach your card ending 1111 by [day].`
    const change = async (line: number) => done(await changeReturnItem(neha, { number, lineId: (await detailOf(number)).lines[line]!.id, outcome: 'refund' }))
    await change(1)
    expect((await card(order)).says).toBe(`${refunded} No refund was due for the Oxford Shirt. We will dispatch the Poplin Shirt in size L and send you the tracking details.`)
    await change(2)
    expect((await card(order)).says).toBe(`${refunded} No refund was due for the Oxford Shirt and the Poplin Shirt.`)
    expect((await onOrder(order)).line).toBe(`Return RT-0: ${formatINR(refundAmount)} refunded for the Linen Shirt on [today]. No refund was due for the Oxford Shirt and the Poplin Shirt.`)
    expect((await officePage(number)).match(/Outcome No refund/g)).toHaveLength(2)
  })

  it('is not said to be refunded in the office when the return is closed or exchanged with none due', async () => {
    for (const [items, second] of [
      [[came('refund'), refused('refund')], 'No refund Received Not accepted'],
      [[came('refund'), came('exchange')], 'Exchange for size L Received Accepted'],
    ] as const) {
      const { order, number } = await request(items, { exchangeHandover: 'pickup' })
      const [neha, arjun] = [await actor('assistant'), await actor('manager')]
      done(await markPickedUp(neha, { number }))
      await check(number, items)
      expect(await officePage(number)).toContain('Outcome Refund ₹981.34 Received Accepted')
      done(await issueRefund(arjun, { number: order.number, amount: String(order.total / 100), reason: 'goodwill', method: 'original' }))
      if (items[1].wants === 'refund') done(await sendBackRefused(neha, { number, carrier: 'Delhivery', awb: 'BACK123456' }))
      else done(await markExchanged(neha, { number }))
      expect(await officePage(number)).toMatch(new RegExp(`The Linen Shirt White, .* Outcome No refund Received Accepted .* The Oxford Shirt Sky, .* Outcome ${second}`))
    }
  })
})

describe('the end of a return of which an item was exchanged', () => {
  /** Its state, outcome and refund: in the office's list, and in the download. */
  async function inOffice(number: string) {
    const { rows } = await listReturns({ q: number })
    const [download] = await rowsOf(exportReturns({ q: number }))
    return { list: rows.map((r) => [r.status, returnOutcome(r), r.refundAmount]).flat(), download: [download!.status, download!.outcome, download!.refundAmount] }
  }
  /** What can still be returned of the order: by its customer, and by staff for them. */
  const left = async (order: Placed) => [
    (await asBrowser(order.browser, async () => (await getReturnable(order.number))!)).lines.map((l) => l.quantity),
    (await getBookable(order.number))!.lines.map((l) => l.quantity),
  ]
  const newSizeSent = async (number: string) => done(await sendNewSize(await actor('assistant'), { number, carrier: 'Delhivery', awb: 'NEW123456', sentOn: istDateValue(new Date()) }))

  it.each([
    ['handed over at the pickup', 'pickup', 'Your exchange is complete: We have received the Linen Shirt and the Oxford Shirt.'],
    ['sent after it', 'after', 'Your exchange has been dispatched: We have received the Linen Shirt and the Oxford Shirt. We dispatched the Oxford Shirt in size L on [today] with Delhivery, AWB NEW123456.'],
  ] as const)('is an exchange when the other item was refunded from the order, with its new size %s', async (_, exchangeHandover, says) => {
    const items: Items = [came('refund'), came('exchange')]
    const { order, number } = await request(items, { exchangeHandover })
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    done(await markPickedUp(neha, { number }))
    await check(number, items)
    done(await issueRefund(arjun, { number: order.number, amount: String((await detailOf(number)).ret.refundAmount / 100), reason: 'other', method: 'original' }))
    if (exchangeHandover === 'after') await newSizeSent(number)
    done(await closeReturn(arjun, { number, reason: 'refunded' }))

    expect(await inOffice(number)).toEqual({ list: ['exchanged', 'Exchange', 0], download: ['Exchanged', 'Exchange', 0] })
    expect((await card(order)).says).toBe(says)
    expect((await onOrder(order)).line).toBe('Return RT-0: exchange completed for the Oxford Shirt. No refund was due for the Linen Shirt.')
  })

  it.each([
    ['all that was left of the payment', (order: Placed, paid: Paise) => order.total - paid],
    ['the amount of the item', async (_: Placed, __: Paise, number: string) => (await detailOf(number)).ret.refundAmount],
  ])('is its refund, with the new size sent, when an item changed to a refund was paid from the order: %s', async (_, given) => {
    await savePolicies({ returnFee: 0, exchangeHandover: 'after' })
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const order = await place([await variant('the-linen-shirt', 'White', 'M'), await variant('the-oxford-shirt', 'Sky', 'M'), await variant('the-poplin-shirt', 'White', 'M')])
    for (const [slug, colour] of [['the-oxford-shirt', 'Sky'], ['the-poplin-shirt', 'White']] as const) await setStock((await variant(slug, colour, 'L')).id, 5)
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    const number = await ask(order, ['refund', 'exchange', 'exchange'])
    done(await markPickedUp(neha, { number }))
    await check(number, [came('refund'), came('exchange'), came('exchange')])
    const paid = (await detailOf(number)).ret.refundAmount
    done(await refundReturn(arjun, { number, amount: String(paid / 100), method: 'original' }))
    done(await changeReturnItem(neha, { number, lineId: (await detailOf(number)).lines[1]!.id, outcome: 'refund' }))
    done(await issueRefund(arjun, { number: order.number, amount: String((await given(order, paid, number)) / 100), reason: 'goodwill', method: 'original' }))
    await newSizeSent(number)
    // With the amount of the item still shown as due, staff say that it was paid already.
    if ((await detailOf(number)).ret.status === 'received') done(await closeReturn(arjun, { number, reason: 'refunded' }))

    const refund = formatINR(paid)
    expect(await inOffice(number)).toEqual({ list: ['refunded', 'Refund', paid], download: ['Refunded', 'Refund', paid] })
    expect((await card(order)).says).toBe(
      `Your refund has been issued: We have refunded ${refund} for the Linen Shirt. It will reach your card ending 1111 by [day]. No refund was due for the Oxford Shirt. We dispatched the Poplin Shirt in size L on [today] with Delhivery, AWB NEW123456.`,
    )
    expect((await onOrder(order)).line).toBe(`Return RT-0: ${refund} refunded for the Linen Shirt on [today]. Exchange completed for the Poplin Shirt. No refund was due for the Oxford Shirt.`)
  })

  it.each([
    [0, 'neither', 'The parcel did not contain the Oxford Shirt.'],
    [1, 'only one', 'For the Oxford Shirt, we received 1 item instead of 2.'],
  ])('is an exchange when %i (%s) of two pieces came back whose new size was handed over, and they cannot be returned again', async (pieces, _, says) => {
    const items: Items = [refused('refund'), { wants: 'exchange', booked: 2, came: pieces }]
    const { order, number } = await request(items, { exchangeHandover: 'pickup' })
    const l = await variant('the-oxford-shirt', 'Sky', 'L')
    const before = await stockOf(l.id)
    done(await markPickedUp(await actor('assistant'), { number }))
    expect(await stockOf(l.id)).toBe(before - 2)
    await check(number, items)
    expect(await left(order)).toEqual([[0, 0], [0, 0]])
    await finish(number)

    expect(await inOffice(number)).toEqual({ list: ['exchanged', 'Exchange', 0], download: ['Exchanged', 'Exchange', 0] })
    // Both new ones are the customer's, so nothing is offered again.
    expect((await onOrder(order)).line).toBe(`Return RT-0: exchange completed for the Oxford Shirt (quantity 2). ${says} ${SENT_BACK}`)
    expect(await offered(order)).toEqual([])
    expect(await left(order)).toEqual([[0, 0], [0, 0]])
    expect(await stockOf(l.id)).toBe(before - 2)
  })
})

describe('a return of an order with less left to refund than its items came to', () => {
  const LIMIT = 'Your refund is limited to the amount you paid for this order, less any refund already issued or due.'

  it('refunds what was collected at the door, and never says more', async () => {
    await savePolicies({ returnFee: 100_00 })
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const order = await place([await variant('the-linen-shirt', 'White', 'M')], { method: 'cod' })
    await packAndShip(order.number, nextAwb())
    done(await markDelivered(neha, { number: order.number, at: istDateTimeValue(new Date()), collected: '500' }))
    await openAccount(order)
    const form = await page(order, ReturnPage)
    expect(form).toContain('₹500 to a UPI ID or bank account in your name')
    expect(form).toMatch(new RegExp(`Refund ₹500 To a UPI ID or bank account in your name, [^.]+\\. ${LIMIT}`))
    // The fee is not what makes the refund less, and the cash on delivery fee could not be refunded either.
    expect(form).not.toMatch(/Return fee|cash on delivery fee/)
    expect(await getBookable(order.number)).toMatchObject({ refundable: 500_00 })

    const number = await ask(order, ['refund'])
    expect((await told(order))['return-scheduled']).not.toContain('fee')
    expect((await card(order)).says).toContain('will then refund ₹500 to a UPI ID or bank account in your name.')
    const promised = 'refund ₹500 to your UPI ID or bank account'
    done(await markPickedUp(neha, { number }))
    expect((await told(order))['return-picked-up']).toContain(`and then ${promised}.`)
    const [line] = (await detailOf(number)).lines
    expect(await markReceived(neha, { number, lines: [{ id: line!.id, restock: false }] })).toMatchObject({ ok: true, message: expect.stringContaining('Next, refund ₹500.') })
    expect((await told(order))['return-received']).toContain(`We will then ${promised} and notify you`)
    const refund = { number, method: 'upi', upiId: 'meera@okaxis', reference: 'UTR500' }
    expect(await refundReturn(arjun, { ...refund, amount: '1199' })).toMatchObject({ ok: false, fieldErrors: { amount: `The maximum refund for this return is ₹500, the amount available to refund on order ${order.number}.` } })
    done(await refundReturn(arjun, { ...refund, amount: '500' }))
    expect((await told(order))['return-refunded']).toContain('We have refunded ₹500 for your Stitchford return RT-0')
    expect((await onOrder(order)).line).toBe('Return RT-0: ₹500 refunded for the Linen Shirt on [today].')
  })

  it('follows each refund recorded on the order, and leaves what another of its returns is to refund', async () => {
    await savePolicies({ returnFee: 0 })
    const arjun = await actor('manager')
    const order = await place([await variant('the-linen-shirt', 'White', 'M'), await variant('the-oxford-shirt', 'Sky', 'M')])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    expect(order.total).toBe(1_799_00)
    const first = await ask(order, ['refund', null])
    expect((await card(order)).says).toContain('will then refund ₹981.34 to your card ending 1111.')
    done(await issueRefund(arjun, { number: order.number, amount: '1000', reason: 'goodwill', method: 'original' }))
    expect((await card(order)).says).toContain('will then refund ₹799 to your card ending 1111.')

    // The first return is to refund all that is left, so the other item is taken back for nothing more, and it is said so.
    expect(await page(order, ReturnPage)).toMatch(new RegExp(`Your refund No refund is due for this return\\. .* Refund ₹0 ${LIMIT} Request pickup .* We will check the item within 2 working days of receiving it\\.`))
    const second = await ask(order, [null, 'refund'])
    expect(await card(order)).toEqual({
      says: expect.stringMatching(/^Your pickup is booked: The courier will collect the Oxford Shirt on [^.]+\.$/),
      steps: expect.stringMatching(/^Pickup booked [^,]+, between 10 am and 6 pm, Return received$/),
    })
    expect((await detailOf(second)).limited).toBe(true)
    done(await cancelReturn(arjun, { number: first, reason: 'customer' }))
    expect((await card(order)).says).toContain('will then refund ₹799 to your card ending 1111.')
    done(await markPickedUp(await actor('assistant'), { number: second }))
    await check(second, [came('refund')])
    await finish(second)
    expect((await told(order))['return-refunded']).toContain('We have refunded ₹799 for your Stitchford return RT-0')
  })

  it('promises no return in the message of a delivery recorded after its window has closed', async () => {
    const neha = await actor('assistant')
    const order = await place([await variant('the-linen-shirt', 'White', 'M')])
    await packAndShip(order.number, nextAwb())
    const today = new Date()
    const closed = addDays(today, 15)
    const recorded = await markDelivered(neha, { number: order.number, at: istDateTimeValue(today) }, addDays(today, 16))
    expect(done(recorded).message).toBe(`Order ${order.number} marked as delivered. Its return window closed on ${formatDate(closed, addDays(today, 16))}. A message is queued for the customer.`)
    expect((await told(order))['order-delivered']).toMatch(new RegExp(`^Your Stitchford order ${order.number} was delivered on [A-Z][a-z]+ \\[today\\]\\.$`))
  })

  it('says that a pickup was due once its day has gone, and what to do if the courier did not come', async () => {
    const yesterday = addDays(new Date(), -1)
    const missed = async (number: string) => db.update(returns).set({ pickupDate: istDateValue(yesterday) }).where(eq(returns.number, number))
    const due = `Pickup due ${formatDate(yesterday)}`
    const call = 'If your parcel has not been collected, please contact customer care and we will arrange a new pickup date.'
    const refund = await request([came('refund'), came('refund')], {})
    expect((await card(refund.order)).says).toMatch(/^Your pickup is booked: The courier will collect the Linen Shirt and the Oxford Shirt on \[day\], between 10 am and 6 pm\. We check returns/)
    await missed(refund.number)
    expect(await card(refund.order)).toEqual({
      says: `Your return is booked: The courier was due to collect the Linen Shirt and the Oxford Shirt on [day]. ${call} We check returns within 2 working days of receiving them, and will then refund ₹1,799 to your card ending 1111.`,
      steps: expect.stringContaining(`${due}, Return received`),
    })

    const exchange = await request([came('exchange'), came('exchange')], { exchangeHandover: 'pickup' })
    await missed(exchange.number)
    expect((await card(exchange.order)).says).toBe(`Your exchange is booked: The courier was due to collect the Linen Shirt and the Oxford Shirt and deliver your new sizes on [day]. ${call}`)
    // What was booked is said without the day where the items are listed.
    expect(await page(exchange.order, ReturnPage)).toContain('Return RT-0 booked. Track your return')
  })

  it('promises no refund once all that was paid has been refunded', async () => {
    await savePolicies({ returnFee: 0, exchangeHandover: 'pickup' })
    const [neha, arjun] = [await actor('assistant'), await actor('manager')]
    const order = await place([await variant('the-linen-shirt', 'White', 'M'), await variant('the-oxford-shirt', 'Sky', 'M')])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    done(await issueRefund(arjun, { number: order.number, amount: '1799', reason: 'goodwill', method: 'original' }))
    const number = await ask(order, ['exchange', 'exchange'])
    const [linen] = (await detailOf(number)).lines
    done(await changeReturnItem(neha, { number, lineId: linen!.id, outcome: 'refund' }))
    expect((await told(order))['return-changed']).toBe('Your Stitchford return RT-0 has been updated. The Linen Shirt in White, size M, will no longer be exchanged.')
    done(await markPickedUp(neha, { number }))
    expect((await card(order)).says).toBe('Your return is on its way to us: The courier collected the Linen Shirt and the Oxford Shirt on [today] and delivered the Oxford Shirt in size L.')
    await check(number, [came('refund'), came('exchange')])
    expect(await card(order)).toEqual({ says: 'We have checked your return: We have received the Linen Shirt and the Oxford Shirt.', steps: 'Picked up [today], Return received' })
    expect(await page(order, ReturnPage)).toContain('size M (40) Return received. Track your return')
    done(await markExchanged(neha, { number }))
    expect((await onOrder(order)).line).toBe('Return RT-0: exchange completed for the Oxford Shirt. No refund was due for the Linen Shirt.')
    expect(await page(order, ReturnPage)).toContain('size M (40) Returned. ₹981.34')
  })

  it.each<[string, Partial<PoliciesSettings>, (order: Placed) => Promise<string>]>([
    [
      'all that was paid has been refunded',
      { returnFee: 0 },
      async (order) => {
        done(await issueRefund(await actor('manager'), { number: order.number, amount: String(order.total / 100), reason: 'goodwill', method: 'original' }))
        return ask(order, ['refund'])
      },
    ],
    ['the return fee is more than was paid for the item', { returnFee: 1_000_00 }, (order) => ask(order, ['refund'])],
    [
      'it is of a replacement, sent free of charge',
      { returnFee: 0 },
      async (first) => {
        const order = await taken(first, { source: 'replacement', replaces: first.number, address: ADDRESS, expectedTotal: 0 })
        await packAndShip(order.number, nextAwb())
        await deliver(order.number)
        const { lines, firstPickup } = (await getBookable(order.number))!
        return done(await bookReturn(await actor('assistant'), { number: order.number, lines: [{ orderLineId: lines[0]!.orderLineId, quantity: 1, reason: 'Too small', outcome: 'refund' }], sentBy: 'pickup', pickupDate: firstPickup })).returnNumber!
      },
    ],
  ])('is booked, collected and received without the promise of a refund when %s', async (_, policies, book) => {
    await savePolicies(policies)
    const order = await place([await variant('the-poplin-shirt', 'White', 'M')])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    const number = await book(order)
    done(await markPickedUp(await actor('assistant'), { number }))
    await check(number, [came('refund')])
    for (const recipient of [order.email, order.mobile]) {
      expect(await told({ email: recipient })).toMatchObject({
        'return-scheduled':
          'Your Stitchford return RT-0 is booked. The courier will collect the Poplin Shirt in White, size M, on [day], between 10 am and 6 pm. Please pack each item in its original bag, with all tags attached. The courier will bring the return label.',
        'return-picked-up': 'We have collected your Stitchford return RT-0.',
        'return-received': 'We have received the parcel for your Stitchford return RT-0. No further action is needed. Thank you for shopping with us.',
      })
    }
  })
})

/** A customer with an account, and an order of a Poplin Shirt that staff take for them, paid in cash. */
async function customer(): Promise<Pick<Placed, 'mobile' | 'email' | 'browser'>> {
  const who = { ...contact(), browser: newBrowser() }
  await openAccount(who)
  return who
}
const ADDRESS = { pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: '', city: 'Bengaluru', stateCode: '29' }
const AT_A_STALL = { source: 'stall', handedOver: true, address: {} }
async function taken<Who extends Pick<Placed, 'mobile' | 'email' | 'browser'>>(who: Who, choices: Record<string, unknown>): Promise<Who & { number: string }> {
  const m = await variant('the-poplin-shirt', 'White', 'M')
  await setStock(m.id, 5)
  const [{ price }] = (await db.select({ price: products.price }).from(products).where(eq(products.slug, 'the-poplin-shirt'))) as [{ price: number }]
  const lines = [{ variantId: m.id, quantity: 1 }]
  const { number } = done(await createOrder(await actor('manager'), { id: randomUUID(), lines, mobile: who.mobile, email: who.email, fullName: 'Meera Iyer', payment: 'cash', waiveFees: true, expectedTotal: price, ...choices }))
  return { ...who, number: number! }
}
const tracked = async ({ number, mobile, browser }: Pick<Placed, 'number' | 'mobile' | 'browser'>) => done(await asBrowser(browser, () => trackOrder(number, mobile))).order

describe('one of two sizes of a shirt returned', () => {
  it('is named with its colour and size, in the message, on the return’s card and under the order', async () => {
    await savePolicies({ returnFee: 0, exchangesOn: true, exchangeHandover: 'pickup' })
    const sizes = [await variant('the-oxford-shirt', 'Sky', 'M'), await variant('the-oxford-shirt', 'Sky', 'L')]
    for (const size of sizes) await setStock(size.id, 5)
    const order = await place(sizes.map(({ id }) => ({ id, quantity: 1 })))
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)

    const number = await ask(order, [null, 'refund'])
    expect((await told(order))['return-scheduled']).toMatch(/^Your Stitchford return RT-0 is booked\. The courier will collect the Oxford Shirt in Sky, size L, on \[day\], between 10 am and 6 pm\. /)
    expect((await card(order)).says).toMatch(/^Your pickup is booked: The courier will collect the Oxford Shirt \(Sky, size L\) on \[day\], between 10 am and 6 pm\. /)
    expect((await onOrder(order)).notes).toBe('Oxford Shirt (Sky, size L) return booked')
    // The one kept can still be returned, and the list says which it is.
    expect(await page(order, AccountPage)).toContain('Return the Oxford Shirt (Sky, size M)')

    done(await markPickedUp(await actor('assistant'), { number }))
    await check(number, [came('refund')])
    await finish(number)
    expect((await card(order)).says).toMatch(/^Your refund has been issued: We have refunded ₹[\d.]+ for the Oxford Shirt \(Sky, size L\)\. /)
    expect(await onOrder(order)).toMatchObject({ notes: 'Oxford Shirt (Sky, size L) returned', line: expect.stringMatching(/^Return RT-0: ₹[\d.]+ refunded for the Oxford Shirt \(Sky, size L\) /) })
  })
})

describe('one of two of an item returned', () => {
  it('says how many, in the message, on the return’s card and under the order, until both are back', async () => {
    await savePolicies({ returnFee: 0, exchangesOn: true, exchangeHandover: 'pickup' })
    const shirt = await variant('the-oxford-shirt', 'Sky', 'M')
    await setStock(shirt.id, 5)
    const order = await place([{ id: shirt.id, quantity: 2 }])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)

    const first = await ask(order, ['refund'], 1)
    expect((await told(order))['return-scheduled']).toMatch(/^Your Stitchford return RT-0 is booked\. The courier will collect the Oxford Shirt in Sky, size M, quantity 1 of 2, on \[day\], /)
    expect((await card(order)).says).toMatch(/^Your pickup is booked: The courier will collect the Oxford Shirt \(quantity 1 of 2\) on \[day\], between 10 am and 6 pm\. /)
    expect(await onOrder(order)).toMatchObject({ notes: 'Oxford Shirt (quantity 1 of 2) return booked' })
    expect((await tracked(order)).noMoreReturns).toBeNull()
    done(await markPickedUp(await actor('assistant'), { number: first }))
    await check(first, [came('refund')])
    await finish(first)
    expect(await onOrder(order)).toMatchObject({ notes: 'Oxford Shirt (quantity 1 of 2) returned', line: expect.stringMatching(/ refunded for the Oxford Shirt \(quantity 1 of 2\) /) })

    // The other one, and nothing more can come back.
    const second = await ask(order, ['refund'])
    expect((await card(order)).says).toContain('the Oxford Shirt (quantity 1 of 2)')
    expect((await tracked(order)).noMoreReturns).toBe(ALL_RETURNED)
    expect(await page(order, OrderPage)).toContain(ALL_RETURNED)
    expect(await onOrder(order)).toMatchObject({ notes: 'Oxford Shirt (quantity 1 of 2) returned; Oxford Shirt (quantity 1 of 2) return booked' })
    done(await markPickedUp(await actor('assistant'), { number: second }))
    await check(second, [came('refund')])
    await finish(second)
    expect(await onOrder(order)).toMatchObject({ notes: 'Oxford Shirt returned' })
  })
})

describe('an item that was in none of an order’s return parcels', () => {
  it('is said once under the order, as many of it as there are, until it comes after all', async () => {
    await savePolicies({ returnFee: 0 })
    const shirts = [await variant('the-linen-shirt', 'White', 'M'), await variant('the-oxford-shirt', 'Sky', 'M')]
    for (const { id } of shirts) await setStock(id, 5)
    const order = await place(shirts.map(({ id }) => ({ id, quantity: 2 })))
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    for (const notes of ['Linen Shirt (quantity 1 of 2) returned; Oxford Shirt (quantity 1 of 2) not in the return parcel', 'Linen Shirt returned; Oxford Shirt (quantity 1 of 2) not in the return parcel']) {
      const number = await ask(order, ['refund', 'refund'], 1)
      done(await markPickedUp(await actor('assistant'), { number }))
      await check(number, [came('refund'), missing('refund')])
      await finish(number)
      expect(await onOrder(order)).toMatchObject({ notes })
    }
    const last = await ask(order, [null, 'refund'])
    expect(await onOrder(order)).toMatchObject({ notes: 'Linen Shirt returned; Oxford Shirt return booked' })
    done(await markPickedUp(await actor('assistant'), { number: last }))
    await check(last, [{ wants: 'refund', booked: 2 }])
    await finish(last)
    expect(await onOrder(order)).toMatchObject({ notes: 'Oxford Shirt and Linen Shirt returned' })
  })
})

describe('an order of which every item was exchanged', () => {
  it('says until when the new size can be returned, on each of its pages, while its window is open', async () => {
    const { order, number } = await request([came('exchange'), came('exchange')], { exchangeHandover: 'pickup' })
    done(await markPickedUp(await actor('assistant'), { number }))
    await check(number, [came('exchange'), came('exchange')])
    const closes = formatDate(returnsCloseOn((await asBrowser(order.browser, () => getOrderForViewer(order.number)))!)!)
    const says = `${ALL_RETURNED} If the new size does not fit, please contact customer care by ${closes}, and we will arrange its return.`
    expect((await tracked(order)).noMoreReturns).toBe(says)
    expect(await page(order, OrderPage)).toContain(`${ALL_RETURNED} ${NEW_SIZE}`)
    expect(await onOrder(order)).toMatchObject({ nothingLeft: `${ALL_RETURNED} ${NEW_SIZE}` })

    await deliveredEarlier(order, 40)
    expect((await tracked(order)).noMoreReturns).toBe(ALL_RETURNED)
  })

  it('names no day that passes before the new size is there', async () => {
    const { order, number } = await request([came('exchange'), came('exchange')], { exchangeHandover: 'after' })
    const { noMoreReturns } = await tracked(order)
    expect(noMoreReturns).toBe(ALL_RETURNED)
    done(await markPickedUp(await actor('assistant'), { number }))
    await check(number, [came('exchange'), came('exchange')])
    // Sent today, it has a week to arrive, and as much again to be tried on.
    await finish(number)
    expect((await tracked(order)).noMoreReturns).toMatch(/ If the new size does not fit, please contact customer care by /)
    expect(await onOrder(order)).toMatchObject({ nothingLeft: `${ALL_RETURNED} ${NEW_SIZE}` })
    await deliveredEarlier(order, 10)
    expect((await tracked(order)).noMoreReturns).toBe(ALL_RETURNED)
    expect(await onOrder(order)).toMatchObject({ nothingLeft: ALL_RETURNED })
  })
})

describe('two of an item exchanged', () => {
  it.each([
    ['pickup', 'return-picked-up', /^We have collected your Stitchford return RT-0 and delivered size L\./],
    ['after', 'return-picked-up', /We will dispatch size L and send you the tracking details\./],
    ['after', 'return-new-size-sent', /^We have dispatched size L for your Stitchford return RT-0 with Delhivery/],
  ] as const)('names their size once, as when they were booked: %s, %s', async (exchangeHandover, kind, says) => {
    const items: Items = [{ wants: 'exchange', booked: 2 }, { wants: 'refund' }]
    const { order, number } = await request(items, { exchangeHandover })
    done(await markPickedUp(await actor('assistant'), { number }))
    if (kind === 'return-new-size-sent') {
      await check(number, items)
      await finish(number)
    }
    const messages = await told(order)
    expect(messages[kind]).toMatch(says)
    for (const text of Object.values(messages)) expect(text).not.toContain('your new sizes')
  })
})

describe('an item that comes in one size', () => {
  /** The Denim Shirt and the Chambray Shirt as items in one colour and one size. */
  let denim: number
  let chambray: number
  beforeAll(async () => {
    const oneSize = async (slug: string, colour: string) => {
      const { id } = await variant(slug, colour, 'M')
      const [product] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug))
      await db.delete(variants).where(and(eq(variants.productId, product!.id), ne(variants.id, id)))
      await db.update(variants).set({ size: 'One size' }).where(eq(variants.id, id))
      await db.update(products).set({ sizeSystem: 'one-size' }).where(eq(products.id, product!.id))
      return id
    }
    denim = await oneSize('the-denim-shirt', 'Indigo')
    chambray = await oneSize('the-chambray-shirt', 'Light blue')
  })

  it.each([
    ['one', () => [denim], { sent: 'a replacement', label: 'Replacement', noun: 'replacement', listed: 'a replacement' }],
    ['two of them', () => [denim, chambray], { sent: 'replacements', label: 'Replacements', noun: 'replacements', listed: 'replacements' }],
    ['one of them, and another for a new size,', async () => [denim, (await variant('the-oxford-shirt', 'Sky', 'M')).id], { sent: 'your new items', label: 'New items', noun: 'new items', listed: 'size L and a replacement' }],
  ])('has a replacement and no new size, handed over at the pickup or sent after it: %s', async (_, bought, { sent, label, noun, listed }) => {
    const neha = await actor('assistant')
    await setStock((await variant('the-oxford-shirt', 'Sky', 'L')).id, 20)
    const read: string[] = []
    /** What the customer and staff read of it now, all of it kept for the last check. */
    const now = async (order: Placed, number: string) => {
      const [customer, messages, office, steps] = [await card(order), await told(order), await officePage(number), await officeSteps(number)]
      read.push(customer.says, customer.steps, ...Object.values(messages), office, steps)
      return { ...customer, messages, office, dialogs: steps }
    }
    const book = async (exchangeHandover: 'pickup' | 'after') => {
      await savePolicies({ returnFee: 0, exchangeHandover })
      const ids = await bought()
      for (const id of ids) await setStock(id, 20)
      const order = await place(ids.map((id) => ({ id })))
      await packAndShip(order.number, nextAwb())
      await deliver(order.number)
      await openAccount(order)
      const asked = await asBrowser(order.browser, async () => {
        const info = (await getReturnable(order.number))!
        const lines = info.lines.map((l) => ({ orderLineId: l.orderLineId, quantity: 1, reason: 'Arrived damaged', resolution: 'exchange', exchangeSize: l.size === 'One size' ? l.size : 'L' }))
        return requestReturn({ orderNumber: order.number, lines, pickupDate: info.pickupDates[0], refundTo: 'original' })
      })
      return { order, number: done(asked).returnNumber }
    }

    const atPickup = await book('pickup')
    expect(await now(atPickup.order, atPickup.number)).toMatchObject({
      says: expect.stringMatching(new RegExp(`^Your exchange is booked: The courier will collect [^,]+ on \\[day\\], between 10 am and 6 pm, and deliver ${sent} at the same time\\. Exchanges are free\\.$`)),
      steps: expect.stringMatching(new RegExp(`, ${label} delivered At the time of pickup$`)),
      messages: { 'return-scheduled': expect.stringContaining(`, between 10 am and 6 pm, and deliver ${sent} at the same time.`) },
      office: expect.stringContaining(`The courier delivers ${listed} when collecting the return.`),
      dialogs: expect.stringMatching(new RegExp(`Stock is deducted for ${listed}, delivered at pickup\\.[^]*Send the ${noun} once the parcel has been received\\.`)),
    })
    done(await markPickedUp(neha, { number: atPickup.number }))
    expect(await now(atPickup.order, atPickup.number)).toMatchObject({
      says: expect.stringMatching(new RegExp(`^Your exchange is complete: The courier collected .+ on \\[today\\] and delivered ${sent}\\.$`)),
      steps: `Picked up [today], ${label} delivered At the time of pickup`,
      messages: { 'return-picked-up': `Your Stitchford exchange RT-0 is complete. We have collected your parcel and delivered ${sent}.` },
      office: expect.stringContaining(`${listed.charAt(0).toUpperCase()}${listed.slice(1)} delivered at pickup.`),
    })
    const { lines } = await detailOf(atPickup.number)
    const refuse = await markReceived(neha, { number: atPickup.number, lines: lines.map((l) => ({ id: l.id, restock: false, accepted: false, refusal: WORN })) })
    expect(refuse).toMatchObject({ ok: false, fieldErrors: Object.fromEntries(lines.map((l, i) => [`lines.${i}.accepted`, `The customer already has the ${l.size === 'One size' ? 'replacement' : 'new size'}, so this item must be accepted.`])) })

    const after = await book('after')
    expect(await now(after.order, after.number)).toMatchObject({
      says: expect.stringContaining(`We will dispatch ${sent} once the courier has collected your parcel.`),
      steps: expect.stringMatching(new RegExp(`, ${label} dispatched After the pickup$`)),
      messages: { 'return-scheduled': expect.stringContaining(`We will dispatch ${sent} once the courier has collected your parcel.`) },
      office: expect.stringMatching(new RegExp(`${label} sent separately\\. When the courier has collected the return, choose “Send the ${noun}”\\.`)),
    })
    const parcel = { number: after.number, carrier: 'Delhivery', awb: 'NEW123456', sentOn: istDateValue(new Date()) }
    expect(await sendNewSize(neha, parcel)).toMatchObject({ ok: false, message: `Return ${after.number} has not been collected yet, so its ${noun} cannot be sent.` })
    done(await markPickedUp(neha, { number: after.number }))
    expect(await now(after.order, after.number)).toMatchObject({
      says: expect.stringContaining(`We will dispatch ${sent} and send you the tracking details.`),
      messages: { 'return-picked-up': `We have collected your Stitchford exchange RT-0. We will dispatch ${sent} and send you the tracking details.` },
      dialogs: expect.stringContaining(`Send the ${noun}\n`),
    })
    const { lines: collected } = await detailOf(after.number)
    expect(await markReceived(neha, { number: after.number, lines: collected.map((l) => ({ id: l.id, restock: false })) })).toMatchObject({ ok: true, message: expect.stringContaining(` Next, send the ${noun}.`) })
    expect(await markExchanged(neha, { number: after.number })).toMatchObject({ ok: false, message: `First send the ${noun} for return ${after.number}, then mark it as exchanged.` })
    expect(await closeReturn(await actor('manager'), { number: after.number, reason: 'refunded' })).toMatchObject({ ok: false, message: `First send the ${noun} for return ${after.number}, or change the ${noun.endsWith('s') ? 'items' : 'item'} to a refund.` })
    expect(await sendNewSize(neha, parcel)).toMatchObject({ ok: true, message: expect.stringContaining(`${label} dispatched with Delhivery.`) })
    expect(await sendNewSize(neha, parcel)).toMatchObject({ ok: false, message: `The ${noun} ${noun.endsWith('s') ? 'have' : 'has'} already been sent for return ${after.number}.` })
    expect(await now(after.order, after.number)).toMatchObject({
      says: expect.stringContaining(`We dispatched ${sent} on [today] with Delhivery, AWB NEW123456.`),
      steps: `Picked up [today], ${label} dispatched [today]`,
      messages: { 'return-new-size-sent': expect.stringContaining(`We have dispatched ${sent} for your Stitchford exchange RT-0 with Delhivery`) },
      office: expect.stringMatching(new RegExp(`Exchange dispatched Email .* ${label} Dispatched `)),
    })
    for (const text of read) expect(text).not.toMatch(/\bnew sizes?\b|size one size/i)
  })

  it('is replaced by another when the fault is ours, and no size is named', async () => {
    await savePolicies({ returnFee: 0, exchangeHandover: 'after' })
    const id = denim
    await setStock(id, 5)
    const order = await place([{ id, quantity: 2 }])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    const replace = (reason: string) =>
      asBrowser(order.browser, async () => {
        const info = (await getReturnable(order.number))!
        const [line] = info.lines
        return requestReturn({ orderNumber: order.number, lines: [{ orderLineId: line!.orderLineId, quantity: 2, reason, resolution: 'exchange', exchangeSize: 'One size' }], pickupDate: info.pickupDates[0], refundTo: 'original' })
      })
    // None left, or fewer than are returned.
    await setStock(id, 0)
    expect(await replace('Arrived damaged')).toMatchObject({ ok: false, message: 'This item is no longer in stock. Please choose a refund.' })
    await setStock(id, 1)
    expect(await replace('Arrived damaged')).toMatchObject({ ok: false, message: 'Only 1 left. Please reduce the quantity or choose a refund.' })
    await setStock(id, 5)
    const number = done(await replace('Arrived damaged')).returnNumber
    expect(await card(order)).toEqual({
      says: expect.stringMatching(/^Your exchange is booked: .* We will dispatch replacements once the courier has collected your parcel\.$/),
      steps: expect.stringMatching(/, Replacements dispatched After the pickup$/),
    })

    // The office offers a refund in its place, and the exchange again.
    const arjun = await actor('manager')
    const { lines } = await detailOf(number)
    expect(await changeReturnItem(arjun, { number, lineId: lines[0]!.id, outcome: 'refund' })).toMatchObject({ ok: true, message: expect.stringMatching(/^Item changed to a refund\./) })
    await setStock(id, 0)
    expect(await changeReturnItem(arjun, { number, lineId: lines[0]!.id, outcome: 'One size' })).toMatchObject({ ok: false, fieldErrors: { outcome: 'This item is not in stock. Choose a refund.' } })
    await setStock(id, 1)
    expect(await changeReturnItem(arjun, { number, lineId: lines[0]!.id, outcome: 'One size' })).toMatchObject({ ok: false, fieldErrors: { outcome: 'Only 1 left. Choose a refund.' } })
    await setStock(id, 5)
    expect(await changeReturnItem(arjun, { number, lineId: lines[0]!.id, outcome: 'One size' })).toMatchObject({ ok: true, message: expect.stringMatching(/^Item changed to an exchange\./) })

    done(await markPickedUp(await actor('assistant'), { number }))
    await check(number, [{ wants: 'exchange', booked: 2 }])
    await finish(number)
    expect(await card(order)).toEqual({
      says: 'Your exchange has been dispatched: We have received the Denim Shirt (quantity 2). We dispatched replacements on [today] with Delhivery, AWB NEW123456.',
      steps: 'Picked up [today], Replacements dispatched [today]',
    })
    expect(await page(order, ReturnPage)).toContain('Exchanged.')
    const messages = await told(order)
    expect(messages['return-changed']).toContain('The Denim Shirt in Indigo, one size, will be exchanged.')
    expect(messages['return-new-size-sent']).toMatch(/^We have dispatched replacements for your Stitchford exchange RT-0 with Delhivery/)
    for (const text of [...Object.values(messages), await page(order, ReturnPage), await page(order, OrderPage)]) expect(text).not.toMatch(/size One size/i)
    expect(await stockOf(id)).toBe(3)
  })
})

describe('an order placed before the days to return were changed', () => {
  it('keeps the days it was sold with, in its messages and on the slip in its parcel', async () => {
    const { returnDays } = (await readDocument('settings.policies')).published as PoliciesSettings
    const order = await place([await variant('the-linen-shirt', 'White', 'M')])
    await savePolicies({ returnDays: returnDays + 6 })
    try {
      const staff = newBrowser()
      done(await asBrowser(staff, () => signInStaff('arjun@stitchford.com', 'stitchford-office-2026')))
      const slip = await page({ number: order.number, browser: staff }, () => PackingSlipsPage({ searchParams: Promise.resolve({ orders: order.number }) }))
      expect(slip).toContain(`return it within ${returnDays} days of delivery.`)
      const later = await place([await variant('the-linen-shirt', 'White', 'M')])
      expect((await told(order))['order-confirmed']).toContain(`return it within ${returnDays} days of delivery.`)
      expect((await told(later))['order-confirmed']).toContain(`return it within ${returnDays + 6} days of delivery.`)
    } finally {
      await savePolicies({ returnDays })
    }
  })
})

describe('an order whose returns are arranged with customer care', () => {
  beforeAll(() => savePolicies({ returnFee: 0 }))

  it('is told so for a replacement, before and after it is delivered', async () => {
    const first = await place([{ id: (await variant('the-poplin-shirt', 'White', 'M')).id }])
    await openAccount(first)
    const order = await taken(first, { source: 'replacement', replaces: first.number, address: ADDRESS, expectedTotal: 0 })
    expect(await page(order, ReturnPage)).toContain('has not been delivered yet. To return or exchange an item after delivery, please contact customer care.')
    expect(await tracked(order)).toMatchObject({ returnsByCare: true })
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    expect((await told(order))['order-delivered']).toMatch(/To request a return or exchange, please call or WhatsApp customer care on [+0-9 ]+ with your order number, and we will arrange the pickup for you\.$/)
    // The customer's own order is returned from the account.
    expect(await tracked(first)).toMatchObject({ returnsByCare: false })
  })

  it('names no place, and promises no pickup, for a sale handed over at a stall', async () => {
    const order = await taken(await customer(), AT_A_STALL)
    const receipt = (await told(order))['stall-receipt']!
    expect(receipt).toMatch(/return it until [A-Z][a-z]+ \d+ [A-Z][a-z]+\. Both are free\. To request a return or exchange, please call or WhatsApp customer care on [+0-9 ]+ with your order number, and we will book it for you\./)
    expect(receipt).toContain('Billed to Meera Iyer, Maharashtra. Place of supply: Maharashtra, code 27.')
    expect(await tracked(order)).toMatchObject({ deliverTo: null, returnsByCare: true, returnTerms: { noAddress: true } })
    expect(await page(order, OrderPage)).toMatch(/Contact details Meera Iyer Mobile [+0-9 ]+ Delivery Handed over at our stall/)
    expect(await page(order, InvoicePage)).toMatch(/Billed to Meera Iyer Maharashtra State code 27 Contact details Mobile [+0-9 ]+ meera/)
  })
})

describe('the account’s earlier orders', () => {
  it('offer to take back only what was sold with returns or exchanges', async () => {
    const [linen, oxford] = [await variant('the-linen-shirt', 'White', 'M'), await variant('the-oxford-shirt', 'Sky', 'M')]
    for (const size of [linen, oxford]) await setStock(size.id, 5)
    const order = await place([{ id: linen.id }, { id: oxford.id }])
    await packAndShip(order.number, nextAwb())
    await deliver(order.number)
    await openAccount(order)
    const sold = (slug: string, as: { noReturns?: boolean; exchangeOnly?: boolean }) =>
      db.update(orderLines).set({ noReturns: false, exchangeOnly: false, ...as }).where(and(eq(orderLines.orderId, order.id), eq(orderLines.productSlug, slug)))
    const offered = async () => /(?:Return|Exchange) (?:items|the [A-Za-z ]+?)(?: from order SF-\d+)? (?:Returns|Exchanges) accepted until/.exec(await page(order, AccountPage))?.[0] ?? null
    await savePolicies({ exchangesOn: true })
    expect(await offered()).toBe(`Return items from order ${order.number} Returns accepted until`)
    await sold('the-linen-shirt', { noReturns: true })
    expect(await offered()).toBe('Return the Oxford Shirt Returns accepted until')
    await sold('the-oxford-shirt', { exchangeOnly: true })
    expect(await offered()).toBe('Exchange the Oxford Shirt Exchanges accepted until')
    // With exchanges off, or nothing returnable at all, the order's own page says when an item can still be sent back.
    await savePolicies({ exchangesOn: false })
    expect(await offered()).toBeNull()
    await savePolicies({ exchangesOn: true })
    await sold('the-oxford-shirt', { noReturns: true })
    expect(await offered()).toBeNull()
  })
})

describe('a refund paid in cash', () => {
  it('is told of as such for an order, and until then with the time it takes', async () => {
    const arjun = await actor('manager')
    const order = await taken(await customer(), { source: 'phone', address: ADDRESS })
    done(await cancelOrder(arjun, { number: order.number, reason: 'customer' }))
    const [refund] = await listRefunds((await orderOf(order.number)).id)
    const due = 'We will refund ₹849 in cash within 5 to 7 working days'
    expect((await told(order))['order-cancelled']).toBe(`Your Stitchford order ${order.number} has been cancelled at your request. ${due}, and notify you when the refund has been issued.`)
    const promised = 'Your payment will be refunded in cash within 5 to 7 working days.'
    expect(await page(order, OrderPage)).toMatch(new RegExp(`${promised} .* Paid ₹849 in cash ${due}\\.`))
    expect((await tracked(order)).refund).toBe(promised)

    done(await payRefund(arjun, { refundId: refund!.id }))
    expect((await told(order))['refund-issued']).toBe(`We have refunded ₹849 for your Stitchford order ${order.number} in cash.`)
    expect(await page(order, OrderPage)).toMatch(/Your payment has been refunded in full\. .* Paid ₹849 in cash ₹849 refunded in cash on \[today\]\./)
  })

  it('is told of as such for a return, with nothing said to be on its way', async () => {
    await savePolicies({ returnFee: 100_00 })
    const neha = await actor('assistant')
    const order = await taken(await customer(), AT_A_STALL)
    const [line] = (await getBookable(order.number))!.lines
    const { returnNumber: number } = done(await bookReturn(neha, { number: order.number, lines: [{ orderLineId: line!.orderLineId, quantity: 1, reason: 'Too big', outcome: 'refund' }], sentBy: 'customer' }))
    await check(number!, [came('refund')])
    await finish(number!)
    const refunded = 'We have refunded ₹749, after deducting the ₹100 return fee, for'
    expect((await told(order))['return-refunded']).toBe(`${refunded} your Stitchford return RT-0 (order ${order.number}) in cash.`)
    expect(await card(order)).toEqual({ says: `Your refund has been issued: ${refunded} the Poplin Shirt in cash.`, steps: 'Return booked, Return received, Refunded in cash [today]' })
    expect((await onOrder(order)).line).toBe('Return RT-0: ₹749 refunded in cash for the Poplin Shirt on [today], after deducting the ₹100 return fee.')
    // The customer has it, so it is no longer shown as a return in progress, and the office expects nothing.
    const [ret] = await asBrowser(order.browser, listAccountReturns)
    expect(isActiveReturn(ret!)).toBe(false)
    expect((await detailOf(number!)).ret.refundExpectedBy).toBeNull()
  })
})
