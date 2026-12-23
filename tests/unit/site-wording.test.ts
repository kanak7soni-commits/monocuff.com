import { describe, expect, it } from 'vitest'
import { wordingLeading } from '@/lib/site/catalogue'
import { changesBetween } from '@/lib/site/changes'
import { checkCopy } from '@/lib/site/copy-checks'
import { wordingFields } from '@/lib/site/copy-fields'
import { factValues, settingsWithFacts } from '@/lib/site/facts'
import { derivedSettings } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { thanksByName, WORDING_PARTS, wordingSettingsSchema, wordingText, type WordingSettings } from '@/lib/site/wording'

const words = startingSettings.words

describe('the standard wording', () => {
  it('starts with the words the pages had, its facts filled in', () => {
    const shown = settingsWithFacts(startingSettings).words
    expect(shown.notFound).toEqual({ heading: 'Page not found', text: 'The page you are looking for may have moved or is no longer available.', links: [] })
    expect(shown.bag.text).toBe('Explore our range, with free delivery on orders of ₹999 or more.')
    expect(shown.error.text).toBe('Please try again. If the problem continues, contact customer care on [+91 22 6900 0418](tel:+912269000418).')
    const free = { ...startingSettings, policies: { ...startingSettings.policies, standardFee: 0 } }
    expect(settingsWithFacts(free).words.bag.text).toBe('Explore our range, with free delivery across India.')
  })

  it('starts Track an order with the words it had, the opening hours from Settings', () => {
    expect(settingsWithFacts(startingSettings).words.track).toEqual({
      intro: 'Enter the order number from your confirmation email and the mobile number used at checkout.',
      accountHeading: 'Have an account?',
      accountText: 'Sign in to view all your orders, track returns and refunds, and download GST invoices.',
      helpHeading: 'Cannot find your order number?',
      helpText: `Our customer care team can find it for you, ${derivedSettings(startingSettings).hours}.`,
    })
  })

  it('passes its own checks', () => {
    expect(wordingSettingsSchema.parse(words)).toEqual(words)
    expect(checkCopy(wordingFields(words), { facts: factValues(startingSettings) })).toEqual({ problems: [], notes: [] })
  })

  it('needs a heading for each page, and allows an empty text', () => {
    const found = wordingSettingsSchema.safeParse({ ...words, bag: { heading: ' ', text: '' } })
    expect(found.error?.issues.map((i) => [i.path.join('.'), i.message])).toEqual([['bag.heading', 'Enter the heading.']])
    expect(wordingSettingsSchema.safeParse({ ...words, signIn: { heading: 'Sign in', text: '', benefits: [] } }).success).toBe(true)
  })

  it('leaves out links to what is not in the shop, keeping the words of a text', () => {
    const links = [{ label: 'Linen shirts', href: '/men/linen-shirts' }, { label: 'Track an order', href: '/track' }]
    const shown = wordingLeading({ ...words, notFound: { ...words.notFound, links }, search: { text: 'See our [linen shirts](/men/linen-shirts).' } }, new Set())
    expect(shown.notFound.links).toEqual([links[1]])
    expect(shown.search.text).toBe('See our linen shirts.')
    // Every text that may hold a link, whichever part it is in.
    const link = 'See our [linen shirts](/men/linen-shirts).'
    const everywhere = Object.fromEntries(WORDING_PARTS.map((p) => [p.key, { ...words[p.key], ...Object.fromEntries(p.fields.filter((f) => f.long).map((f) => [f.name, link])) }])) as WordingSettings
    const open = wordingLeading(everywhere, new Set())
    for (const p of WORDING_PARTS) for (const f of p.fields) if (f.long) expect(wordingText(open, p.key, f.name), `${p.key}.${f.name}`).toBe('See our linen shirts.')
    expect(wordingLeading({ ...words, notFound: { ...words.notFound, links } }, new Set(['/men/linen-shirts'])).notFound.links).toEqual(links)
  })

  it('says in words what a restored version changes', () => {
    const then = { ...words, wishlist: { ...words.wishlist, heading: 'No items yet' } }
    expect(changesBetween('settings.words', words, then)).toEqual([{ what: 'Empty wishlist: heading', from: 'Your wishlist is empty', to: 'No items yet' }])
    expect(WORDING_PARTS.map((part) => part.key).sort()).toEqual(Object.keys(words).sort())
  })

  it('puts the customer’s first name after the heading of the order confirmation', () => {
    expect(words.order).toEqual({ heading: 'Thank you', text: '', stepsHeading: 'What happens next', accountHeading: 'Save your details for next time' })
    expect(thanksByName(words.order.heading, 'Kabir')).toBe('Thank you, Kabir')
    expect(thanksByName(words.order.heading, '')).toBe('Thank you')
    expect(thanksByName('Thank you for your order.', 'Kabir')).toBe('Thank you for your order, Kabir')
    expect(thanksByName('Thank you for your order.', '')).toBe('Thank you for your order.')
    for (const mark of ['!', '…', ' ,', '?']) expect(thanksByName(`Thank you${mark}`, 'Kabir'), mark).toBe('Thank you, Kabir')
  })

  it('names each text by the label it has on the screen, in the history too', () => {
    const then = { ...words, order: { ...words.order, text: 'We hope you enjoy your shirts.', stepsHeading: 'Your order from here' } }
    expect(changesBetween('settings.words', words, then)).toEqual([
      { what: 'Order confirmation: text', from: 'None', to: 'We hope you enjoy your shirts.' },
      { what: 'Order confirmation: heading above the steps', from: 'What happens next', to: 'Your order from here' },
    ])
    const found = wordingSettingsSchema.safeParse({ ...words, order: { ...words.order, stepsHeading: '' } })
    expect(found.error?.issues.map((i) => [i.path.join('.'), i.message])).toEqual([['order.stepsHeading', 'Enter the heading above the steps.']])
    for (const part of WORDING_PARTS) for (const field of part.fields) expect(words[part.key], `${part.key}.${field.name}`).toHaveProperty(field.name)
  })
})
