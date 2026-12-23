import { describe, expect, it } from 'vitest'
import { sellerSnapshot } from '@/lib/invoice'
import { BRAND_FILE_JPEG, BRAND_FILE_MAX_BYTES, BRAND_FILE_SVG, BRAND_FILE_TOO_LARGE, BRAND_FILE_WRONG_TYPE, brandFileProblem } from '@/lib/site/brand-files'
import { stringsIn } from '@/lib/site/checks'
import { factOptions, factValues, settingsWithFacts, wordsOnShop } from '@/lib/site/facts'
import { factsFollowing } from '@/lib/site/setting-facts'
import { contactSettingsSchema, derivedSettings, menusSettingsSchema, offersWhatsapp, storeSettingsSchema, type ContactSettings, type SiteSettings } from '@/lib/site/settings'
import { socialName } from '@/lib/site/social'
import { contactFromForm, contactToForm, storeFromForm, storeToForm } from '@/lib/site/settings-forms'
import { returnAddress, returnLabel } from '@/lib/site/parcels'
import { startingSettings } from '@/lib/site/starting-settings'
import { phoneNumber, telHref, tollFree, whatsappHref } from '@/lib/site/telephone'
import { textWithoutWhatsapp, withoutWhatsapp } from '@/lib/site/whatsapp'
import { startingDocuments, startingPages, startingStories } from '@/server/site/starting-content'

/*
 * How the shop is identified and reached (Settings, Store details and Contact and legal; Site,
 * Menus and footer): telephone numbers of every kind, WhatsApp offered or not in every word of the
 * shop, the CIN, the logo and icon, and the social media links.
 */

const contactWith = (change: Partial<ContactSettings>): SiteSettings => ({ ...startingSettings, contact: { ...startingSettings.contact, ...change } })
const withoutChat = contactWith({ whatsapp: { on: false, phone: '' } })
const CALL = 'tel:+912269000418'

/** The problems of a contact form with some fields changed, by field. */
function problems(change: Record<string, string>): Record<string, string> {
  const parsed = contactSettingsSchema.safeParse(contactFromForm({ ...contactToForm(startingSettings.contact), ...change }))
  return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]))
}

describe('telephone numbers', () => {
  it('takes landlines, mobiles and toll-free numbers as people write them, and dials each correctly', () => {
    for (const [typed, stated, href] of [
      ['+91 22 4000 1234', '+91 22 4000 1234', 'tel:+912240001234'],
      ['022-4000-1234', '+91 22 4000 1234', 'tel:+912240001234'],
      ['(022) 4000 1234', '+91 22 4000 1234', 'tel:+912240001234'],
      ['98200 00000', '+91 98200 00000', 'tel:+919820000000'],
      ['098200 00000', '+91 98200 00000', 'tel:+919820000000'],
      ['91 98200 00000', '+91 98200 00000', 'tel:+919820000000'],
      ['1800 123 4567', '1800 123 4567', 'tel:18001234567'],
      ['1860-2662-100', '1860 2662 100', 'tel:18602662100'],
      ['+91 1800 123 4567', '1800 123 4567', 'tel:18001234567'],
      ['91 1800 123 4567', '1800 123 4567', 'tel:18001234567'],
      // Ten digits beginning 911800 are a mobile number, not the country's code before a toll-free one.
      ['91180 01234', '+91 91180 01234', 'tel:+919118001234'],
    ] as const) {
      expect(phoneNumber(typed), typed).toBe(stated)
      expect(telHref(stated)).toBe(href)
      // What the shop states can be saved again as it is.
      expect(phoneNumber(stated)).toBe(stated)
    }
    expect(tollFree('1800 123 4567')).toBe(true)
    expect(tollFree('+91 98200 00000')).toBe(false)
  })

  it('refuses what is no number in India, and says what is wanted', () => {
    for (const typed of ['', '12345', '+44 20 7946 0958', '98200 0000', 'call us', '1800 12', '+91 022 4000 1234']) expect(phoneNumber(typed), typed).toBeNull()
    expect(problems({ 'clientServices.phone': '12345' })['clientServices.phone']).toBe(
      'Enter the number with +91 and ten digits, or a toll-free 1800 or 1860 number, for example +91 22 4000 1234 or 1800 123 4567.',
    )
    expect(problems({ 'clientServices.phone': '' })['clientServices.phone']).toBe('Enter the telephone number.')
    expect(problems({ 'grievanceOfficer.phone': '1800 123 4567' })).toEqual({})
  })
})

describe('contact settings', () => {
  it('still reads a document saved before WhatsApp and the CIN: WhatsApp on the telephone number, no CIN', () => {
    const stored: Record<string, unknown> = { ...startingSettings.contact }
    delete stored.whatsapp
    delete stored.cin
    const contact = contactSettingsSchema.parse(stored)
    expect(contact.whatsapp).toEqual({ on: true, phone: '' })
    expect(contact.cin).toBe('')
    expect(derivedSettings(contactWith(contact)).whatsappHref).toBe('https://wa.me/912269000418')
  })

  it('opens chats with WhatsApp’s own number, or none while it is not offered', () => {
    const own = contactWith({ whatsapp: { on: true, phone: '+91 98200 00000' } })
    expect(derivedSettings(own).whatsappHref).toBe('https://wa.me/919820000000')
    expect(derivedSettings(own).phoneHref).toBe(CALL)
    expect(factValues(own).whatsappHref).toBe('https://wa.me/919820000000')
    expect(derivedSettings(withoutChat).whatsappHref).toBeNull()
    expect(offersWhatsapp(withoutChat)).toBe(false)
    expect(whatsappHref('1800 123 4567')).toBe('https://wa.me/9118001234567')
  })

  it('asks for a WhatsApp number when the telephone is toll-free, unless WhatsApp is off', () => {
    expect(problems({ 'clientServices.phone': '1800 123 4567' })).toEqual({
      'whatsapp.phone': 'The telephone number is toll-free. Please enter the number you use for WhatsApp.',
    })
    expect(problems({ 'clientServices.phone': '1800 123 4567', 'whatsapp.phone': '98200 00000' })).toEqual({})
    expect(problems({ 'clientServices.phone': '1800 123 4567', 'whatsapp.on': 'off' })).toEqual({})
    expect(problems({ 'whatsapp.on': 'perhaps' })['whatsapp.on']).toBe('Choose whether WhatsApp is offered.')
  })

  it('takes a CIN of the right form, and keeps it with an order’s seller', () => {
    expect(problems({ cin: 'U14101MH2024' }).cin).toContain('21-character CIN')
    const contact = contactSettingsSchema.parse(contactFromForm({ ...contactToForm(startingSettings.contact), cin: ' u14101mh2024 ptc123456 ' }))
    expect(contact.cin).toBe('U14101MH2024PTC123456')
    expect(sellerSnapshot(contact).cin).toBe('U14101MH2024PTC123456')
    expect(sellerSnapshot(startingSettings.contact)).not.toHaveProperty('cin')
    expect(factsFollowing('contact', 'cin')).toEqual(['cin'])
  })

  it('takes a manufacturer with an address, and the terms say who makes the clothing', () => {
    expect(problems({ 'maker.name': 'Kaveri Garments' })).toEqual({ 'maker.address': 'Enter the manufacturer’s address, or clear the name.' })
    expect(problems({ 'maker.address': '14 Mill Road, Tiruppur 641601' })).toEqual({ 'maker.name': 'Enter the manufacturer’s name, or clear the address.' })
    expect(problems({ 'maker.name': 'Kaveri Garments', 'maker.address': '14 Mill Road, Tiruppur 641601' })).toEqual({})
    // A document saved before it could be entered has none.
    expect(contactSettingsSchema.parse({ ...startingSettings.contact, maker: undefined }).maker).toEqual({ name: '', address: '' })
    expect(factValues(startingSettings).clothingMade).toBe('We manufacture the clothing offered on this website and sell it under our own brand name.')
    expect(factValues(contactWith({ maker: { name: 'Kaveri Garments', address: '14 Mill Road, Tiruppur 641601' } })).clothingMade).toBe(
      'The clothing offered on this website is manufactured for us and sold under our own brand name.',
    )
    expect(factsFollowing('contact', 'maker.name')).toEqual(['clothingMade'])
  })

  it('sends parcels back to their own address and telephone, or to the registered office and customer care', () => {
    const { legalName, registeredOffice, clientServices } = startingSettings.contact
    expect(returnAddress(startingSettings)).toBe(`${legalName}, ${registeredOffice} (telephone ${clientServices.phone})`)
    // A document saved before it could be entered has none.
    expect(contactSettingsSchema.parse({ ...startingSettings.contact, parcels: undefined }).parcels).toEqual({ address: '', phone: '' })
    // Each follows its own field; the full stop at the end of an address does not end the sentence it is put into.
    const parcels = (address: string, phone = '') => contactWith({ parcels: { address, phone } })
    expect(returnAddress(parcels('Gala 6, Rahul Compound, Bhiwandi, Maharashtra 421302.'))).toBe(`${legalName}, Gala 6, Rahul Compound, Bhiwandi, Maharashtra 421302 (telephone ${clientServices.phone})`)
    expect(returnAddress(parcels('', '+91 98200 00000'))).toBe(`${legalName}, ${registeredOffice} (telephone +91 98200 00000)`)
    expect(factValues(parcels('12 Mill Road, Surat 395003')).returnAddress).toContain('12 Mill Road, Surat 395003')
    expect(factValues(parcels('12 Mill Road, Surat 395003')).registeredOffice).toBe(registeredOffice)
    expect(factsFollowing('contact', 'parcels.address')).toEqual(['returnAddress'])
    expect(factsFollowing('contact', 'parcels.phone')).toEqual(['returnAddress'])
    expect(factsFollowing('contact', 'registeredOffice')).toEqual(['registeredOffice', 'returnAddress'])
    // Once parcels have an address of their own, the registered office no longer reaches the return pages.
    expect(factsFollowing('contact', 'registeredOffice', parcels('12 Mill Road, Surat 395003'))).toEqual(['registeredOffice'])
    // An address no courier could return a parcel to is refused beside its field.
    expect(problems({ 'parcels.address': '12 Mill Road, Surat' })).toEqual({ 'parcels.address': 'Include the PIN code, so that parcels can be returned to you.' })
    expect(problems({ 'parcels.address': '12 Mill Road, Surat 395 003', 'parcels.phone': '98200 00000' })).toEqual({})
    expect(problems({ 'parcels.phone': '12345' })['parcels.phone']).toContain('Enter the number with +91')
  })

  it('puts the store’s name first on a parcel, then the legal name where it adds something and there is room', () => {
    const { legalName, registeredOffice, clientServices } = startingSettings.contact
    expect(returnLabel(startingSettings)).toEqual({ name: 'Stitchford', legalName, address: registeredOffice, phone: clientServices.phone })
    // A store that trades under a name of its own: a parcel sent to the company alone would not be recognised.
    const trading = { ...contactWith({ legalName: 'R. K. Mehta Traders' }), store: { ...startingSettings.store, name: 'Loom & Co' } }
    expect(returnAddress(trading)).toMatch(/^Loom & Co, R\. K\. Mehta Traders, /)
    expect(returnLabel(trading)).toMatchObject({ name: 'Loom & Co', legalName: 'R. K. Mehta Traders' })
    expect(returnLabel(contactWith({ legalName: 'STITCHFORD' })).legalName).toBeNull()
    const long = `${'Unit 14, Second floor, Laxmi Industrial Estate, '.repeat(5)}Mumbai 400053`
    expect(returnLabel(contactWith({ parcels: { address: long, phone: '' } }))).toMatchObject({ name: 'Stitchford', legalName: null, address: long })
  })

  it('offers the CIN as a fact once there is one, and WhatsApp’s facts while it is offered', () => {
    const offered = (settings: SiteSettings) =>
      factOptions(factValues(settings), { whatsappOn: offersWhatsapp(settings) })
        .filter((fact) => fact.offered)
        .map((fact) => fact.name)
    expect(offered(startingSettings)).toEqual(expect.arrayContaining(['whatsappHref', 'whatsappReply']))
    expect(offered(startingSettings)).not.toContain('cin')
    expect(offered(contactWith({ cin: 'U14101MH2024PTC123456' }))).toContain('cin')
    expect(offered(withoutChat)).not.toEqual(expect.arrayContaining(['whatsappHref']))
    expect(offered(withoutChat)).not.toContain('whatsappReply')
  })
})

describe('the words while WhatsApp is not offered', () => {
  const starting = [
    ...startingPages().map((page) => [page.href, page.document] as const),
    ...startingStories().map((story) => [story.slug, story.document] as const),
    ...startingDocuments().map((document) => [document.key, document.value] as const),
  ]

  it('leaves none in any page, story, menu or home page the shop starts with, and changes nothing else', () => {
    let changed = 0
    for (const [name, document] of starting) {
      const shown = wordsOnShop(document as unknown, startingSettings)
      const without = wordsOnShop(document as unknown, withoutChat)
      const texts = stringsIn(without).map((field) => field.text)
      expect(texts.filter((text) => /whatsapp|wa\.me/i.test(text)), name).toEqual([])
      // Words end as they should: no empty sentence, doubled space or comma left behind.
      for (const text of texts) expect(text, name).not.toMatch(/ {2}|,\s*[,.]|^\s*[,.]|\b(?:or|and)\s*\./)
      if (!/whatsapp/i.test(JSON.stringify(shown))) expect(without, name).toEqual(shown)
      else changed += 1
    }
    expect(changed).toBeGreaterThan(8)
  })

  it('closes up a list of ways to reach the shop', () => {
    const chat = '[chat with us on WhatsApp](https://wa.me/912269000418)'
    for (const [before, after] of [
      ['Write to us by phone, on WhatsApp or by email.', 'Write to us by phone or by email.'],
      ['We will notify you by SMS or on WhatsApp.', 'We will notify you by SMS.'],
      ['They send emails, SMS and WhatsApp messages on our behalf.', 'They send emails and SMS messages on our behalf.'],
      [`Call [+91 22 6900 0418](${CALL}), ${chat} or email us.`, `Call [+91 22 6900 0418](${CALL}) or email us.`],
      [`[Chat with us on WhatsApp](https://wa.me/912269000418) or call [us](${CALL}).`, `Call [us](${CALL}).`],
      [`Email us, call [us](${CALL}) or message us on [WhatsApp](https://wa.me/912269000418).`, `Email us or call [us](${CALL}).`],
      ['By phone, by email or on WhatsApp.', 'By phone or by email.'],
      ['For a gift, tell us on WhatsApp, by phone or by email.', 'For a gift, tell us by phone or by email.'],
      ['Send us a photograph on WhatsApp or email.', 'Send us a photograph by email.'],
      ['Write to us on WhatsApp or at care@stitchford.com.', 'Write to us at care@stitchford.com.'],
      ['Follow us on Instagram and WhatsApp.', 'Follow us on Instagram.'],
      ['We reply to emails and WhatsApp messages within a day.', 'We reply to emails within a day.'],
    ] as const)
      expect(textWithoutWhatsapp(before, CALL), before).toBe(after)
  })

  it('keeps what a sentence asks for after its condition, and the other ways to reach the shop', () => {
    for (const [before, after] of [
      ['If you need help, message us on WhatsApp or call us.', 'If you need help, call us.'],
      ['If your parcel is late, damaged or lost, message us on WhatsApp or call us.', 'If your parcel is late, damaged or lost, call us.'],
      ['If you have a question, call us, message us on WhatsApp or email us.', 'If you have a question, call us or email us.'],
      ['For bulk orders, WhatsApp us or write to care@stitchford.com.', 'For bulk orders, write to care@stitchford.com.'],
      ['Please message us on WhatsApp or call us.', 'Please call us.'],
      ['Call or WhatsApp us on +91 22 6900 0418.', 'Call us on +91 22 6900 0418.'],
      ['Pay by UPI, card, or on delivery, and WhatsApp us the receipt.', 'Pay by UPI, card, or on delivery.'],
      ['Order before 1 pm and WhatsApp your address to us.', 'Order before 1 pm.'],
      ['Questions? [Chat with us on WhatsApp](https://wa.me/912269000418), Monday to Saturday.', `Questions? [Call us](${CALL}), Monday to Saturday.`],
      // Nothing else to do: the sentence goes, and the question it answers with it.
      ['When your order is dispatched, we will message you on WhatsApp.', ''],
      ['Free delivery across India. Need help? WhatsApp us. We are open every day.', 'Free delivery across India. We are open every day.'],
      ['Join our [WhatsApp channel](https://www.whatsapp.com/channel/0029) for new arrivals.', ''],
    ] as const)
      expect(textWithoutWhatsapp(before, CALL), before).toBe(after)
  })

  it('turns a chat inside a sentence into a call, and leaves out any other sentence about WhatsApp', () => {
    expect(textWithoutWhatsapp('If you are unsure, [chat with us on WhatsApp](https://wa.me/91) and our team will help you.', CALL)).toBe(`If you are unsure, [call us](${CALL}) and our team will help you.`)
    // An address is read to its end, round brackets in it included.
    expect(textWithoutWhatsapp('If you are unsure, [chat with us on WhatsApp](https://wa.me/91?text=Size%20(collar)) and our team will help you.', CALL)).toBe(`If you are unsure, [call us](${CALL}) and our team will help you.`)
    expect(textWithoutWhatsapp('Ask at our shop, [on the map](https://example.com/map_(Mumbai)) or on [WhatsApp](https://wa.me/91?text=Size%20(collar)).', CALL)).toBe('Ask at our shop or [on the map](https://example.com/map_(Mumbai)).')
    expect(textWithoutWhatsapp('We cut every shirt in Mumbai. Our WhatsApp is open on Sundays. Delivery is free.', CALL)).toBe('We cut every shirt in Mumbai. Delivery is free.')
    expect(textWithoutWhatsapp('WhatsApp chats open in WhatsApp.', CALL)).toBe('')
    expect(textWithoutWhatsapp('Messages: what you tell us by phone, and the messages you send us on WhatsApp or by email.', CALL)).toBe('Messages: what you tell us by phone, and the messages you send us by email.')
    expect(textWithoutWhatsapp('Every collar is sewn by hand.', CALL)).toBe('Every collar is sewn by hand.')
  })

  it('leaves out one line of several without the others', () => {
    expect(textWithoutWhatsapp('Monday to Saturday, 10 am to 7 pm\nWhatsApp: +91 98200 00418\nEmail: care@stitchford.com', CALL)).toBe('Monday to Saturday, 10 am to 7 pm\nEmail: care@stitchford.com')
    expect(textWithoutWhatsapp('We reply within a day.\r\n\r\nMessage us on WhatsApp.\r\nSunday: closed', CALL)).toBe('We reply within a day.\r\nSunday: closed')
  })

  it('takes out menu links, contact rows, questions and table rows about it, and empties a button', () => {
    const page = {
      slug: 'whatsapp',
      blocks: [
        { type: 'dl', items: [{ term: 'WhatsApp', description: 'We reply quickly.' }, { term: 'Telephone', description: 'Every day.' }] },
        { type: 'faq', items: [{ question: 'Are you on WhatsApp?', answer: 'Yes.' }] },
        { type: 'p', text: 'We are on WhatsApp.' },
        { type: 'p', text: 'We deliver across India.' },
      ],
      cta: { label: 'Ask us', href: 'https://wa.me/912269000418' },
    }
    expect(withoutWhatsapp(page, CALL)).toEqual({
      slug: 'whatsapp',
      blocks: [
        { type: 'dl', items: [{ term: 'Telephone', description: 'Every day.' }] },
        { type: 'p', text: 'We deliver across India.' },
      ],
      cta: { label: '', href: '' },
    })
    // A social page called WhatsApp goes whole, not only its name; so does a section with a heading about it, whatever its text.
    const social = [{ name: 'WhatsApp', href: 'https://example.com/stitchford' }, { name: 'Channel', href: 'https://whatsapp.com/channel/0029' }, { name: 'Instagram', href: 'https://instagram.com/stitchford' }]
    expect(withoutWhatsapp({ social }, CALL)).toEqual({ social: [social[2]] })
    const sections = [
      { type: 'words', heading: 'Order on WhatsApp', text: 'Our team will help you.' },
      { type: 'items', heading: 'New linen', text: 'Ask us on WhatsApp.', products: ['the-linen-shirt'] },
      { type: 'items', heading: '', text: '', products: ['the-oxford-shirt'] },
    ]
    expect(withoutWhatsapp({ sections }, CALL)).toEqual({ sections: [{ type: 'items', heading: 'New linen', text: '', products: ['the-linen-shirt'] }, sections[2]] })
    expect(settingsWithFacts(startingSettings).menus.menuLinks.some((link) => /wa\.me/.test(link.href))).toBe(true)
    expect(settingsWithFacts(withoutChat).menus.menuLinks.some((link) => /wa\.me/.test(link.href))).toBe(false)
  })
})

describe('social media', () => {
  const parse = (social: unknown) => menusSettingsSchema.safeParse({ ...startingSettings.menus, social })

  it('starts empty, also for menus stored before it existed', () => {
    const { social, ...older } = startingSettings.menus
    expect(social).toEqual([])
    expect(menusSettingsSchema.parse(older).social).toEqual([])
  })

  it('completes an address copied without its start, and keeps a name only for another service', () => {
    const parsed = parse([
      { service: 'instagram', name: 'left over', href: 'www.instagram.com/stitchford' },
      { service: 'facebook', name: '', href: 'http://facebook.com/stitchford' },
      { service: 'other', name: ' Threads ', href: 'https://www.threads.net/@stitchford' },
    ])
    expect(parsed.data?.social).toEqual([
      { service: 'instagram', name: '', href: 'https://www.instagram.com/stitchford' },
      { service: 'facebook', name: '', href: 'https://facebook.com/stitchford' },
      { service: 'other', name: 'Threads', href: 'https://www.threads.net/@stitchford' },
    ])
    expect(parsed.data?.social.map(socialName)).toEqual(['Instagram', 'Facebook', 'Threads'])
  })

  it('refuses what is not a web address, another service without a name, and a seventh page', () => {
    const page = { service: 'instagram', name: '', href: 'https://www.instagram.com/stitchford' }
    for (const href of ['', '@stitchford', 'javascript:alert(1)', '/about', 'mailto:care@stitchford.com']) expect(parse([{ ...page, href }]).success, href).toBe(false)
    expect(parse([{ ...page, service: 'other' }]).error?.issues[0]?.path).toEqual(['social', 0, 'name'])
    expect(parse([{ ...page, service: 'myspace' }]).success).toBe(false)
    expect(parse(Array(6).fill(page)).success).toBe(true)
    expect(parse(Array(7).fill(page)).success).toBe(false)
  })
})

describe('the logo, icon and picture for shared links on the form', () => {
  it('come back as they went, and none stays none', () => {
    const logo = { src: '/uploads/brand/logo-1.png', width: 600, height: 100 }
    const own = { ...startingSettings.store, logo }
    expect(storeSettingsSchema.parse(storeFromForm(storeToForm(own)))).toEqual(own)
    expect(storeSettingsSchema.parse(storeFromForm(storeToForm(startingSettings.store)))).toMatchObject({ logo: null, logoDark: null, icon: null, sharePicture: null })
  })

  it('refuses a file the browser already knows will not do', () => {
    const file = { name: 'logo.png', type: 'image/png', size: 1000 }
    expect(brandFileProblem(file)).toBeNull()
    expect(brandFileProblem({ ...file, type: 'image/webp' })).toBeNull()
    expect(brandFileProblem({ name: 'logo.svg', type: 'image/svg+xml', size: 1000 })).toBe(BRAND_FILE_SVG)
    expect(brandFileProblem({ name: 'logo.jpg', type: 'image/jpeg', size: 1000 })).toBe(BRAND_FILE_JPEG)
    expect(brandFileProblem({ name: 'logo.pdf', type: 'application/pdf', size: 1000 })).toBe(BRAND_FILE_WRONG_TYPE)
    expect(brandFileProblem({ ...file, size: BRAND_FILE_MAX_BYTES + 1 })).toBe(BRAND_FILE_TOO_LARGE)
  })
})
