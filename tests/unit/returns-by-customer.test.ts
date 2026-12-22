/**
 * What the shop says while customers send their returns themselves (Settings, Policies, How items are
 * returned): the starting pages, stories, menus and home page read as the shop shows them, with the
 * parts and sentences about doorstep pickup left out (src/lib/site/pickup.ts) and those about sending
 * a parcel in their place. The phrases of the code are in return-terms.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { blocksOnShop, type OffShop } from '@/content/text'
import type { Block, OfferedKey } from '@/content/types'
import { stringsIn } from '@/lib/site/checks'
import { factOptions, factValues, wordsOnShop } from '@/lib/site/facts'
import { packingFor, STARTING_PACKING } from '@/lib/return-terms'
import { returnAddress } from '@/lib/site/parcels'
import { textWithoutPickup, withoutPickup } from '@/lib/site/pickup'
import { policiesFromForm, policiesToForm } from '@/lib/site/settings-forms'
import { policiesSettingsSchema, type SiteSettings } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { startingDocuments, startingPages, startingStories } from '@/server/site/starting-content'

const settingsWith = (change: Partial<SiteSettings['policies']>, selfShipCap = 500_00): SiteSettings => ({
  ...startingSettings,
  policies: { ...startingSettings.policies, ...change, promises: { ...startingSettings.policies.promises, selfShipCap } },
})
const sending = settingsWith({ returnsBy: 'customer' })

/** The parts shown with these services, as src/server/site/index.ts `offShop` reads them from Settings. */
const showing = (...offered: OfferedKey[]): OffShop => ({ categoryShown: () => true, isOffered: (key) => offered.includes(key), products: new Set(), photographs: new Set(), linkIsOpen: () => true })
const ALWAYS: OfferedKey[] = ['upi', 'card', 'netbanking', 'cod', 'deliveryCode', 'notify', 'exchanges']

/** A page's words with these settings. */
function pageWords(href: string, settings: SiteSettings): string {
  const page = startingPages().find((p) => p.href === href)!
  const blocks = wordsOnShop(page.document, settings).blocks as Block[]
  const packed: OfferedKey[] = packingFor(settings.policies, settings.policies.returnsBy) ? ['packing'] : []
  return stringsIn(blocksOnShop(blocks, showing(...ALWAYS, ...packed, settings.policies.returnsBy === 'pickup' ? 'pickup' : 'customerSends')))
    .map((field) => field.text)
    .join('\n')
}

describe('the words while customers send their returns', () => {
  it('promise no pickup and call no return free, on any page, story, menu or home page the shop starts with', () => {
    const starting = [
      ...startingPages().map((page) => [page.href, page.document] as const),
      ...startingStories().map((story) => [story.slug, story.document] as const),
      // The policies hold the choice itself, not words.
      ...startingDocuments().filter((document) => document.key !== 'settings.policies').map((document) => [document.key, document.value] as const),
    ]
    let changed = 0
    for (const [name, document] of starting) {
      const shown = wordsOnShop(document as { blocks?: Block[] }, sending)
      const parts = 'blocks' in shown && Array.isArray(shown.blocks) ? { ...shown, blocks: blocksOnShop(shown.blocks, showing(...ALWAYS, 'customerSends')) } : shown
      const texts = stringsIn(parts).map((field) => field.text)
      expect(texts.filter((text) => /doorstep|pickup|free returns|returns are free/i.test(text)), name).toEqual([])
      for (const text of texts) expect(text, name).not.toMatch(/ {2}|,\s*[,.]|^\s*[,.]|\b(?:or|and)\s*\./)
      if (JSON.stringify(shown) !== JSON.stringify(wordsOnShop(document as unknown, startingSettings))) changed += 1
    }
    expect(changed).toBeGreaterThan(4)
  })

  it('tell customers where to send the parcel and who pays the courier, on the help and legal pages', () => {
    const address = returnAddress(startingSettings)
    const help = pageWords('/help/returns', sending)
    expect(help).toContain(`Send the parcel by tracked courier to ${address}, with your return number inside.`)
    expect(help).toContain('Email us a photograph of the courier receipt, and we will reimburse the courier charge, up to ₹500, separately from your refund')
    expect(pageWords('/help/returns', settingsWith({ returnsBy: 'customer' }, 0))).toContain('The courier charge is payable by you. If the item is faulty, delivered late or not what you ordered, email us')
    expect(pageWords('/legal/terms', sending)).toContain(`send the item by tracked courier to ${address}, with your return number inside the parcel.`)
    // And none of it while the courier collects returns.
    const collected = pageWords('/help/returns', startingSettings)
    expect(collected).toContain('Choose a pickup date')
    expect(collected).not.toContain('Send the parcel by tracked courier')
    expect(collected).not.toMatch(/The courier charge\n/)
  })

  it('lose a pickup inside a sentence, and any other sentence about it', () => {
    for (const [before, after] of [
      ['Free delivery on orders of ₹999 or more. Returns within 15 days, with doorstep pickup.', 'Free delivery on orders of ₹999 or more. Returns within 15 days.'],
      ['Request a return in your account, and choose a date for {{doorstepPickup}}.', 'Request a return in your account.'],
      ['Easy returns, with free doorstep pickup where available.', 'Easy returns.'],
      ['We offer free delivery, easy returns and doorstep pickup.', 'We offer free delivery and easy returns.'],
      ['We offer easy returns and doorstep pickup.', 'We offer easy returns.'],
      ['Every shirt is checked by hand. {{doorstepPickup}} is available across India. Delivery is free.', 'Every shirt is checked by hand. Delivery is free.'],
      ['Our courier will come {{pickupHours}}.', ''],
      ['Choose a pickup date that suits you.', ''],
      ['Keep the tags on. The courier will bring the return label.', 'Keep the tags on.'],
      ['The courier will check the tags at pickup.', ''],
      ['The courier will bring your parcel by 6 pm.', 'The courier will bring your parcel by 6 pm.'],
      ['Every collar is sewn by hand.', 'Every collar is sewn by hand.'],
    ] as const)
      expect(textWithoutPickup(before), before).toBe(after)
  })

  it('leave out a question, a row and a heading named after it', () => {
    const blocks = [
      { type: 'h2', text: 'Doorstep pickup' },
      { type: 'faq', items: [{ question: 'Do you offer doorstep pickup?', answer: 'Yes, across India.' }, { question: 'Can I return an item?', answer: 'Yes, within 15 days, with doorstep pickup.' }] },
      { type: 'dl', items: [{ term: 'Pickup hours', description: 'The courier will come {{pickupHours}}.' }, { term: 'Refunds', description: 'Within 3 working days.' }] },
    ]
    expect(withoutPickup({ blocks })).toEqual({
      blocks: [
        { type: 'faq', items: [{ question: 'Can I return an item?', answer: 'Yes, within 15 days.' }] },
        { type: 'dl', items: [{ term: 'Refunds', description: 'Within 3 working days.' }] },
      ],
    })
  })

  it('offer the pickup details in the facts menu only while the courier collects returns', () => {
    const names = (pickupOn: boolean) => factOptions(factValues(startingSettings), { pickupOn }).filter((fact) => fact.offered).map((fact) => fact.name)
    expect(names(true)).toEqual(expect.arrayContaining(['doorstepPickup', 'pickupHours', 'courierCharge', 'returnAddress']))
    expect(names(false)).not.toContain('doorstepPickup')
    expect(names(false)).not.toContain('pickupHours')
    expect(names(false)).toContain('courierCharge')
  })
})

describe('the first pickup day and the packing instructions', () => {
  it('are stated on the help page as the settings say', () => {
    expect(pageWords('/help/returns', startingSettings)).toContain('Choose a pickup date from the next three working days. Pickups take place between 10 am and 6 pm.')
    expect(pageWords('/help/returns', settingsWith({ firstPickupDay: 3 }))).toContain('Choose a pickup date from three working days, starting 3 working days after your request.')
    expect(pageWords('/help/returns', startingSettings)).toContain('with all tags attached. The courier will bring the return label.')
    // The courier brings no label for a parcel the customer sends.
    expect(pageWords('/help/returns', sending)).toContain('Please pack each item in its original bag, with all tags attached.')
    expect(pageWords('/help/returns', sending)).not.toContain('return label')
    expect(pageWords('/help/returns', settingsWith({ packing: 'Fold each shirt and use any strong bag.' }))).toContain('Fold each shirt and use any strong bag.')
    expect(pageWords('/help/returns', settingsWith({ packing: '' }))).not.toMatch(/original bag, with all tags/)
  })

  it('are kept with the policies, from 1 to 7 working days and up to 300 characters', () => {
    const form = policiesToForm(startingSettings.policies)
    expect(form).toMatchObject({ firstPickupDay: '1', packing: STARTING_PACKING })
    expect(policiesSettingsSchema.parse(policiesFromForm({ ...form, firstPickupDay: '7', packing: '' }))).toMatchObject({ firstPickupDay: 7, packing: '' })
    for (const wrong of [{ firstPickupDay: '0' }, { firstPickupDay: '8' }, { packing: 'a'.repeat(301) }, { packing: 'Send it to {{returnAddress}}.' }]) expect(policiesSettingsSchema.safeParse(policiesFromForm({ ...form, ...wrong })).success).toBe(false)
  })
})

describe('how items are returned, in the office', () => {
  it('starts as doorstep pickup, for a document stored before it could be chosen too', () => {
    expect(startingSettings.policies.returnsBy).toBe('pickup')
    const older = Object.fromEntries(Object.entries(startingSettings.policies).filter(([key]) => key !== 'returnsBy'))
    expect(policiesSettingsSchema.parse(older).returnsBy).toBe('pickup')
  })
  it('is kept with the courier charge reimbursed, which may be left blank', () => {
    const form = { ...policiesToForm(startingSettings.policies), returnsBy: 'customer', 'promises.selfShipCap': '' }
    const saved = policiesSettingsSchema.parse(policiesFromForm(form))
    expect(saved).toMatchObject({ returnsBy: 'customer', promises: { selfShipCap: 0 } })
    expect(policiesToForm(saved)).toMatchObject({ returnsBy: 'customer', 'promises.selfShipCap': '' })
    expect(policiesSettingsSchema.safeParse(policiesFromForm({ ...form, 'promises.selfShipCap': 'five hundred' })).success).toBe(false)
  })
})
