import { describe, expect, it } from 'vitest'
import { menusLeading } from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import { menusFields } from '@/lib/site/copy-fields'
import { settingsWithFacts, startingFacts } from '@/lib/site/facts'
import { footerWithLink, linksOn, menusOnShop } from '@/lib/site/menus'
import { menusSettingsSchema, navItemSchema, type MenusSettings } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'

const MENUS = startingSettings.menus
const problems = (value: unknown) => {
  const parsed = menusSettingsSchema.safeParse(value)
  return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message]))
}

describe('menus stored before links could say where they show', () => {
  // The same document without the values added since.
  const before = {
    ...MENUS,
    itemCounts: undefined,
    nav: { ...MENUS.nav, men: MENUS.nav.men.map(({ label, href, emphasis }) => ({ label, href, emphasis })) },
    footer: { ...MENUS.footer, newsletter: { title: MENUS.footer.newsletter.title, text: MENUS.footer.newsletter.text } },
  }

  it('read as the shop showed them: counts and the newsletter on, Journal on computers only', () => {
    expect(menusSettingsSchema.parse(JSON.parse(JSON.stringify(before)))).toEqual(menusSettingsSchema.parse(MENUS))
    const { nav } = menusSettingsSchema.parse(before)
    expect(linksOn('computers', nav.men).map((l) => l.label)).toContain('Journal')
    expect(linksOn('phones', nav.men).map((l) => l.label)).toEqual(nav.men.map((l) => l.label).filter((label) => label !== 'Journal'))
  })

  it('keep the owner’s own choice for Journal', () => {
    expect(navItemSchema.parse({ label: 'Journal', href: '/journal', show: 'all' }).show).toBe('all')
  })
})

describe('where a link shows', () => {
  const links = [
    { label: 'A', href: '/a' },
    { label: 'B', href: '/b', show: 'computers' as const },
    { label: 'C', href: '/c', show: 'phones' as const },
    { label: 'D', href: '/d', show: 'hidden' as const },
  ]

  it('is everywhere, on one kind of screen, or nowhere', () => {
    expect(linksOn('computers', links).map((l) => l.label)).toEqual(['A', 'B'])
    expect(linksOn('phones', links).map((l) => l.label)).toEqual(['A', 'C'])
  })

  it('takes hidden links from every menu, and a footer column left with none', () => {
    const hidden = { label: 'D', href: '/d', show: 'hidden' as const }
    const menus: MenusSettings = {
      ...MENUS,
      nav: { women: [], men: [...MENUS.nav.men, hidden] },
      menuLinks: [hidden],
      footer: { ...MENUS.footer, columns: [{ title: 'Shop', links: [hidden] }, ...MENUS.footer.columns] },
    }
    const shown = menusOnShop(menus)
    expect(shown.nav.men).toEqual(MENUS.nav.men)
    expect(shown.menuLinks).toEqual([])
    expect(shown.footer.columns).toEqual(MENUS.footer.columns)
  })

  it('leaves out a link without words, such as one that only states a detail left blank', () => {
    const settings = structuredClone(startingSettings)
    settings.menus.nav.men = [{ label: '{{cin}}', href: '/about' }, { label: 'About', href: '/about' }]
    const labels = (cin: string) => settingsWithFacts({ ...settings, contact: { ...settings.contact, cin } }).menus.nav.men.map((link) => link.label)
    expect(labels('')).toEqual(['About'])
    expect(labels('U18101MH2024PTC123456')).toEqual(['U18101MH2024PTC123456', 'About'])
  })

  it('leaves out the words of a newsletter that is not offered', () => {
    const { newsletter } = MENUS.footer
    expect(menusOnShop(MENUS).footer.newsletter).toEqual(newsletter)
    expect(menusOnShop({ ...MENUS, footer: { ...MENUS.footer, newsletter: { ...newsletter, on: false } } }).footer.newsletter).toEqual({ on: false, title: '', text: '' })
  })
})

describe('the menu’s panels', () => {
  const withPanel = (panel: unknown) => ({ ...MENUS, nav: { women: [], men: [{ label: 'Linen', href: '/men/linen-shirts', panel }] } })
  const photo = { src: '/images/editorial/a.jpg', width: 800, height: 1000, alt: 'A man in a linen shirt' }

  it('take a product, or a photograph with its text and link', () => {
    expect(problems(withPanel({ kind: 'none' }))).toEqual({})
    expect(problems(withPanel({ kind: 'product', slug: '' }))).toEqual({ 'nav.men.0.panel.slug': 'Choose a product from the list.' })
    const empty = problems(withPanel({ kind: 'photo', photo: { src: '', alt: '' }, text: '', link: { label: '', href: '' } }))
    expect(empty).toMatchObject({ 'nav.men.0.panel.photo.src': 'Choose a photograph from the library.', 'nav.men.0.panel.text': expect.any(String), 'nav.men.0.panel.link.href': expect.any(String) })
  })

  it('say what they show while the product chosen for them is not in the shop', () => {
    const menus = menusSettingsSchema.parse(withPanel({ kind: 'product', slug: 'the-linen-shirt' }))
    const notes = (context: Partial<Parameters<typeof checkCopy>[1]>) =>
      checkCopy(menusFields(menus), { facts: startingFacts, ...context }).notes.filter((note) => note.path === 'nav.men.0.panel.slug').map((note) => note.message)
    expect(notes({ offShop: new Map([['the-linen-shirt', 'The Linen Shirt']]) })).toEqual([
      'The Linen Shirt is not in the shop. Until it is published, the panel shows the first product in the category, or the newest product if the link is not to a category.',
    ])
    expect(notes({ sitePaths: { paths: [], missing: new Set(['/products/the-linen-shirt']) } })).toEqual([
      'The linen shirt is not in the catalogue, so the panel shows the first product in the category, or the newest product if the link is not to a category. Choose another product.',
    ])
  })

  it('lose the link under a photograph while the category it leads to is hidden', () => {
    const menus = menusSettingsSchema.parse(withPanel({ kind: 'photo', photo, text: 'New linen', link: { label: 'Shop T-shirts', href: '/men/t-shirts' } }))
    const [item] = menusLeading(menus, new Set(['/men/linen-shirts'])).nav.men
    expect(item?.panel).toMatchObject({ kind: 'photo', text: 'New linen', link: { label: '', href: '' } })
    expect(menusLeading(menus, new Set(['/men/linen-shirts', '/men/t-shirts'])).nav.men[0]?.panel).toMatchObject({ link: { label: 'Shop T-shirts', href: '/men/t-shirts' } })
  })
})

describe('Add to the footer', () => {
  const titled = (menus: MenusSettings | null, href: string) => menus?.footer.columns.find((column) => column.links.some((l) => l.href === href))?.title

  it('puts a page beside the pages like it, and any other in the shortest column', () => {
    const { menus } = startingSettings
    expect(titled(footerWithLink(menus, { label: 'Shirt care', href: '/help/shirt-care' }), '/help/shirt-care')).toBe('Customer care')
    expect(titled(footerWithLink(menus, { label: 'Warranty', href: '/legal/warranty' }), '/legal/warranty')).toBe('Legal')
    expect(titled(footerWithLink(menus, { label: 'The Diwali edit', href: '/offers/diwali' }), '/offers/diwali')).toBe('About')
    const care = footerWithLink(menus, { label: 'Shirt care', href: '/help/shirt-care' })!.footer.columns.find((column) => column.title === 'Customer care')!
    expect(care.links.at(-1)).toEqual({ label: 'Shirt care', href: '/help/shirt-care' })
  })

  it('puts a collection in a column of their own, Shop, and the next one beside it', () => {
    const { menus } = startingSettings
    const link = { label: 'Overshirts', href: '/men/overshirts' }
    // No column of the starting footer links to a collection.
    const own = footerWithLink(menus, link)!
    expect(own.footer.columns).toEqual([{ title: 'Shop', links: [link] }, ...menus.footer.columns])
    expect(footerWithLink(own, link)).toBeNull()
    const next = { label: 'Polos', href: '/men/polos' }
    expect(footerWithLink(own, next)!.footer.columns[0]).toEqual({ title: 'Shop', links: [link, next] })
    // A footer with every column it can hold and no collections: the shortest column.
    const full = { ...menus, footer: { ...menus.footer, columns: [...menus.footer.columns, { title: 'More', links: [{ label: 'Stores', href: '/stores' }] }] } }
    expect(footerWithLink(full, link)!.footer.columns).toHaveLength(4)
    expect(titled(footerWithLink(full, link), link.href)).toBe('More')
  })

  it('leaves a footer that links to the page already', () => {
    expect(footerWithLink(startingSettings.menus, { label: 'Delivery', href: '/help/delivery' })).toBeNull()
  })
})

describe('what may be left empty', () => {
  it('is the phone menu’s own links, the region text and the payment methods text', () => {
    expect(problems({ ...MENUS, menuLinks: [], footer: { ...MENUS.footer, regionLine: '', acceptedPaymentsSentence: '' } })).toEqual({})
  })

  it('is the name typed for a service of the list, which has its own: it is asked for with another service only', () => {
    const social = (service: string, name?: string) => ({ ...MENUS, social: [{ service, name, href: 'https://www.instagram.com/yourstore' }] })
    const long = 'The name of a service, longer than any'
    expect(problems(social('instagram'))).toEqual({})
    // Typed with "Another service" chosen, then hidden by a service of the list: it stops nothing, and is not kept.
    expect(problems(social('instagram', long))).toEqual({})
    expect(menusSettingsSchema.parse(social('instagram', 'Threads')).social).toEqual([{ service: 'instagram', name: '', href: 'https://www.instagram.com/yourstore' }])
    expect(problems(social('other', long))).toEqual({ 'social.0.name': 'Keep the name to 24 characters.' })
    expect(problems(social('other', ' '))).toEqual({ 'social.0.name': 'Enter the name of the service, for example Threads.' })
    expect(menusSettingsSchema.parse(social('other', ' Threads ')).social[0]?.name).toBe('Threads')
    // A service that does not exist is refused as before, whatever its name.
    expect(problems(social('', long))).toHaveProperty('social.0.service')
  })

  it('is the newsletter’s text, while the newsletter is turned off', () => {
    const newsletter = (on: boolean) => ({ ...MENUS, footer: { ...MENUS.footer, newsletter: { on, title: '', text: '' } } })
    expect(problems(newsletter(false))).toEqual({})
    expect(Object.keys(problems(newsletter(true)))).toEqual(['footer.newsletter.title', 'footer.newsletter.text'])
  })
})
