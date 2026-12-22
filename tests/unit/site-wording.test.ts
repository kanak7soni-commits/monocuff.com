import { describe, expect, it } from 'vitest'
import { wordingLeading } from '@/lib/site/catalogue'
import { changesBetween } from '@/lib/site/changes'
import { checkCopy } from '@/lib/site/copy-checks'
import { wordingFields } from '@/lib/site/copy-fields'
import { factValues, settingsWithFacts } from '@/lib/site/facts'
import { startingSettings } from '@/lib/site/starting-settings'
import { WORDING_PARTS, wordingSettingsSchema } from '@/lib/site/wording'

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
    expect(wordingLeading({ ...words, notFound: { ...words.notFound, links } }, new Set(['/men/linen-shirts'])).notFound.links).toEqual(links)
  })

  it('says in words what a restored version changes', () => {
    const then = { ...words, wishlist: { ...words.wishlist, heading: 'No items yet' } }
    expect(changesBetween('settings.words', words, then)).toEqual([{ what: 'Empty wishlist: heading', from: 'Your wishlist is empty', to: 'No items yet' }])
    expect(WORDING_PARTS.map((part) => part.key).sort()).toEqual(Object.keys(words).sort())
  })
})
