import { describe, expect, it } from 'vitest'
import { menusWithout } from '@/lib/site/catalogue'
import { linksOn, menusOnShop } from '@/lib/site/menus'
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

  it('lose the link under a photograph while the category it leads to is hidden', () => {
    const menus = menusSettingsSchema.parse(withPanel({ kind: 'photo', photo, text: 'New linen', link: { label: 'Shop T-shirts', href: '/men/t-shirts' } }))
    const [item] = menusWithout(menus, new Set(['/men/t-shirts'])).nav.men
    expect(item?.panel).toMatchObject({ kind: 'photo', text: 'New linen', link: { label: '', href: '' } })
  })
})

describe('what may be left empty', () => {
  it('is the phone menu’s own links, the region text and the payment methods text', () => {
    expect(problems({ ...MENUS, menuLinks: [], footer: { ...MENUS.footer, regionLine: '', acceptedPaymentsSentence: '' } })).toEqual({})
  })

  it('is the newsletter’s text, while the newsletter is turned off', () => {
    const newsletter = (on: boolean) => ({ ...MENUS, footer: { ...MENUS.footer, newsletter: { on, title: '', text: '' } } })
    expect(problems(newsletter(false))).toEqual({})
    expect(Object.keys(problems(newsletter(true)))).toEqual(['footer.newsletter.title', 'footer.newsletter.text'])
  })
})
