import { describe, expect, it } from 'vitest'
import { changesBetween, isCompared, TOLD, type ComparedKey } from '@/lib/site/changes'
import { startingFacts } from '@/lib/site/facts'
import { DOCUMENTS } from '@/lib/site/documents'
import { fieldsOf, MESSAGE_KINDS } from '@/lib/site/messages'
import { startingSettings } from '@/lib/site/starting-settings'
import { fabricsIndex } from '@/content/fabrics'
import { sizeCharts } from '@/content/size-charts'

const settings = startingSettings

/** Every message in other words, and those that can be switched off. */
const everyMessageChanged = {
  kinds: Object.fromEntries(MESSAGE_KINDS.map(({ key, always }) => [key, { ...(always === null ? { off: true } : {}), ...Object.fromEntries(fieldsOf(key).map((field) => [field, 'Other words'])) }])),
  signOff: 'Other words',
  senderName: 'Orders',
  replyTo: 'orders@example.com',
  footer: 'Other words',
}

/** Every path of a document that holds a value, a list counting as one ("footer.newsletter.title", "couriers"). */
function leaves(value: unknown, path = ''): string[] {
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) return Object.entries(value).flatMap(([key, part]) => leaves(part, path ? `${path}.${key}` : key))
  return path ? [path] : []
}

describe('what restoring a version changes', () => {
  it('names every part of the settings that have no drafts, in the words of their screens', () => {
    const undrafted = Object.entries(DOCUMENTS).filter(([key, d]) => !d.drafts && key !== 'settings.sides')
    for (const [key] of undrafted) expect(isCompared(key), key).toBe(true)
    for (const [key, told] of Object.entries(TOLD)) {
      const start = key === 'size-charts' ? sizeCharts : key === 'fabrics.index' ? fabricsIndex : key === 'messages' ? everyMessageChanged : settings[key.slice('settings.'.length) as keyof typeof settings]
      const missing = leaves(DOCUMENTS[key as ComparedKey].schema.parse(start)).filter((path) => !Object.keys(told).some((name) => name === path || name.startsWith(`${path}.`)))
      // The women's menu is no longer edited (STITCHFORD.md §3).
      expect(missing.filter((path) => path !== 'nav.women'), key).toEqual([])
    }
  })

  it('reads amounts, days, times and switches as staff read them', () => {
    const now = settings.policies
    const then = { ...now, standardFee: 9900, expressOn: true, remoteFee: 15000, expressCutoffHour: 15, payMethods: now.payMethods.map((w) => (w.method === 'cod' ? { ...w, on: false } : w)) }
    const changes = changesBetween('settings.policies', now, then)
    expect(changes).toContainEqual({ what: 'Standard delivery fee', from: '₹79', to: '₹99' })
    expect(changes).toContainEqual({ what: 'Express delivery', from: 'Off', to: 'On' })
    expect(changes).toContainEqual({ what: 'Fee for remote areas', from: 'None', to: '₹150' })
    expect(changes.find((c) => c.what === 'Express cut-off time')).toMatchObject({ to: '3 pm' })
    expect(changes.find((c) => c.what === 'Payment methods')?.to).not.toContain('Cash')
    expect(changes).toHaveLength(5)
    expect(changesBetween('settings.policies', now, structuredClone(now))).toEqual([])
  })

  it('reads the words of the messages, with each detail by its name', () => {
    const now = { kinds: { 'order-delivered': { subject: 'Order {{orderNumber}} delivered' } }, senderName: 'Stitchford orders' }
    expect(changesBetween('messages', now, { kinds: { 'order-delivered': { off: true } }, footer: '{{legalName}}' })).toEqual([
      { what: 'Order delivered', from: 'On', to: 'Off' },
      { what: 'Order delivered: subject', from: 'Order “Order number” delivered', to: 'Original wording' },
      { what: 'Sender’s name', from: 'Stitchford orders', to: 'The store name' },
      { what: 'Line at the foot of every email', from: 'Original wording', to: '“Legal name”' },
    ])
  })

  it('reads the return rules and the tax on clothing', () => {
    const now = settings.policies
    const then = { ...now, returnFee: 9900, saleReturns: 'exchange', percentOffShown: true, returnReasons: now.returnReasons.map((reason, index) => (index ? reason : { ...reason, on: false })) }
    expect(changesBetween('settings.policies', now, then)).toEqual([
      { what: 'Return fee', from: '₹0', to: '₹99' },
      { what: 'Returns of Sale items', from: 'Like other items', to: 'Exchange only' },
      { what: 'Percentage off beside sale prices', from: 'Off', to: 'On' },
      { what: `Reasons for a return, ${now.returnReasons[0]!.words}: offered`, from: 'On', to: 'Off' },
    ])
    const { contact } = settings
    const next = { from: '2027-04-01', limit: 3_000_00, lowRate: 5, highRate: 18 }
    expect(changesBetween('settings.contact', contact, { ...contact, clothingGst: { ...contact.clothingGst, lowRate: 12, next } })).toEqual([
      { what: 'GST on clothing: up to the limit', from: '5%', to: '12%' },
      { what: 'GST on clothing: next change', from: 'None', to: '1 April 2027: 5% where the value of a piece before tax is ₹3,000 or less, and 18% where it is higher' },
    ])
  })

  it('says which items of a list come and go, and what changes in those that stay', () => {
    const now = settings.delivery
    const [first, ...rest] = now.couriers
    const then = { ...now, couriers: [{ ...first!, trackingUrl: 'https://example.in/{number}' }, ...rest.slice(1)], holidays: [{ name: 'Holi', from: '2026-03-04', to: '2026-03-04' }] }
    const changes = changesBetween('settings.delivery', now, then)
    expect(changes).toContainEqual({ what: 'Holidays', from: 'None', to: 'Holi' })
    expect(changes).toContainEqual({ what: 'Couriers', from: now.couriers.map((c) => c.name).join(', '), to: then.couriers.map((c) => c.name).join(', ') })
    expect(changes).toContainEqual({ what: `Couriers, ${first!.name}: tracking address`, from: 'None', to: 'https://example.in/{number}' })
  })

  it('says what a chart the owner added would lose or read', () => {
    const kurta = { key: 'chart:kurta', name: 'Kurta sizes', drawing: null, columns: [{ label: 'Chest', unit: 'cm' }], sizes: [{ size: '38', values: [[98, 102]] }] }
    expect(changesBetween('size-charts', { ...sizeCharts, added: [kurta] }, sizeCharts)).toEqual([{ what: 'Size charts added', from: 'Kurta sizes', to: 'None' }])
    const wider = { ...kurta, sizes: [{ size: '38', values: [104] }] }
    expect(changesBetween('size-charts', { ...sizeCharts, added: [kurta] }, { ...sizeCharts, added: [wider] })).toEqual([
      { what: 'Size charts added, Kurta sizes: sizes, 38: measurements', from: '98 to 102', to: '104' },
    ])
  })

  it('tells the usual announcement and the one for certain days apart', () => {
    const now = settings.announcement
    const then = { ...now, on: false, days: { ...now.days, on: true, text: 'The Diwali sale', from: '2026-11-01', until: '2026-11-14' } }
    expect(changesBetween('settings.announcement', now, then)).toEqual([
      { what: 'Usual announcement', from: 'On', to: 'Off' },
      { what: 'Announcement for certain days', from: 'Off', to: 'On' },
      { what: 'For certain days: full text', from: 'None', to: 'The Diwali sale' },
      { what: 'For certain days: first day', from: 'None', to: '1 November 2026' },
      { what: 'For certain days: last day', from: 'None', to: '14 November 2026' },
    ])
  })

  it('shows words as customers read them, and says so when only an unseen part differs', () => {
    const now = settings.announcement
    expect(changesBetween('settings.announcement', now, { ...now, text: 'Free returns within {{returnDays}} days' }, startingFacts)[0]?.to).toBe(`Free returns within ${startingFacts.returnDays} days`)
    const store = { ...settings.store, logo: { src: '/a.svg', width: 1, height: 1 } }
    expect(changesBetween('settings.store', store, { ...store, logo: { ...store.logo, src: '/b.svg' } })).toEqual([{ what: 'Logo', from: null, to: null }])
  })
})
