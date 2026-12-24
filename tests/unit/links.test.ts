import { describe, expect, it } from 'vitest'
import { menuInCategoryOrder, menusWithout } from '@/lib/site/catalogue'
import { withLinksRenamed } from '@/lib/site/renamed-links'
import { startingDocument } from '@/server/site/starting-content'

describe('the links of a renamed collection', () => {
  it('renames each link that read the old name, in a link’s fields and in running text, a filtered view included', () => {
    const before = {
      nav: [{ label: 'Linen shirts', href: '/men/linen-shirts' }, { label: 'White linen', href: '/men/linen-shirts?colour=white' }],
      button: { label: 'Linen shirts', href: '/men/linen-shirts?sort=new' },
      other: { label: 'Linen shirts', href: '/journal/linen-shirts' },
      blocks: ['Read about our [Linen shirts](/men/linen-shirts), our [linen](/men/linen-shirts) and [Linen shirts](/help/care).'],
      count: 3,
      none: null,
    }
    expect(withLinksRenamed(before, '/men/linen-shirts', 'Linen shirts', 'Summer linen')).toEqual({
      ...before,
      nav: [{ label: 'Summer linen', href: '/men/linen-shirts' }, before.nav[1]],
      button: { label: 'Summer linen', href: '/men/linen-shirts?sort=new' },
      blocks: ['Read about our [Summer linen](/men/linen-shirts), our [linen](/men/linen-shirts) and [Linen shirts](/help/care).'],
    })
    expect(withLinksRenamed(before, '/men/oxford-shirts', 'Linen shirts', 'Summer linen')).toBeNull()
    expect(withLinksRenamed(null, '/men/oxford-shirts', 'a', 'b')).toBeNull()
  })
})

describe('the links of a renamed page kept at an old address of it', () => {
  it('take the new name too: they open the same page', () => {
    const before = {
      nav: [{ label: 'Linen shirts', href: '/men/linen' }, { label: 'Linen shirts', href: '/men/linen-shirts?sort=new' }],
      text: 'See [Linen shirts](/men/linen#new), [linen](/men/linen) and [Linen shirts](/men/linen-trousers).',
    }
    const opens = (linked: string) => ['/men/linen', '/men/linen-shirts'].includes(linked)
    expect(withLinksRenamed(before, opens, 'Linen shirts', 'Summer linen')).toEqual({
      nav: [{ label: 'Summer linen', href: '/men/linen' }, { label: 'Summer linen', href: '/men/linen-shirts?sort=new' }],
      text: 'See [Summer linen](/men/linen#new), [linen](/men/linen) and [Linen shirts](/men/linen-trousers).',
    })
    expect(withLinksRenamed(before, () => false, 'Linen shirts', 'Summer linen')).toBeNull()
  })
})

describe('running text around a renamed link', () => {
  const renamed = (text: string, to = 'Linen', from = 'Linen shirts') => withLinksRenamed({ text }, '/men/linen-shirts', from, to)?.text ?? null

  it('stays as it was typed, character for character: bold, italic, other links and the words between them', () => {
    expect(renamed('**Free delivery** for you. See [Linen shirts](/men/linen-shirts), our _lightest_ range, and [the journal](/journal).')).toBe('**Free delivery** for you. See [Linen](/men/linen-shirts), our _lightest_ range, and [the journal](/journal).')
    expect(renamed('4 ** 5, first_last  and [an _airy_ **weave**](/fabrics/irish_linen): [Linen shirts](/men/linen-shirts?colour=sky_blue#top)\n[Linen shirts](/journal) [Linen shirts](/men/linen-shirts/)')).toBe('4 ** 5, first_last  and [an _airy_ **weave**](/fabrics/irish_linen): [Linen](/men/linen-shirts?colour=sky_blue#top)\n[Linen shirts](/journal) [Linen](/men/linen-shirts/)')
    expect(renamed('**Only the words** and [Linen shirts](/journal)')).toBeNull()
  })

  it('keeps the marks around the link and those inside it', () => {
    expect(renamed('**See [Linen shirts](/men/linen-shirts) today** and _[Linen shirts](/men/linen-shirts)_')).toBe('**See [Linen](/men/linen-shirts) today** and _[Linen](/men/linen-shirts)_')
    expect(renamed('[**Linen shirts**](/men/linen-shirts), [_**Linen shirts**_](/men/linen-shirts), [**Linen shirts](/men/linen-shirts) today**')).toBe('[**Linen**](/men/linen-shirts), [_**Linen**_](/men/linen-shirts), [**Linen](/men/linen-shirts) today**')
    // One word of the name set in bold: the new name has no such word.
    expect(renamed('[Linen **shirts**](/men/linen-shirts) and [our **Linen shirts**](/men/linen-shirts)')).toBe('[Linen](/men/linen-shirts) and [our **Linen shirts**](/men/linen-shirts)')
  })

  it('takes a name with brackets or other signs as it is, and never breaks the link', () => {
    expect(renamed('New: [Shirts (linen) + $1](/men/linen-shirts).', 'Linen (50% off) $& $1', 'Shirts (linen) + $1')).toBe('New: [Linen (50% off) $& $1](/men/linen-shirts).')
    // The words of a link cannot hold square brackets, so they are written as round ones, and found again.
    const bracketed = renamed('See **our** [Linen shirts](/men/linen-shirts).', 'Linen [new]')
    expect(bracketed).toBe('See **our** [Linen (new)](/men/linen-shirts).')
    expect(renamed(bracketed!, 'Linen', 'Linen [new]')).toBe('See **our** [Linen](/men/linen-shirts).')
    // The menus' links are fields of their own and hold the name as it is.
    expect(withLinksRenamed({ label: 'Linen shirts', href: '/men/linen-shirts' }, '/men/linen-shirts', 'Linen shirts', 'Linen [new]')).toEqual({ label: 'Linen [new]', href: '/men/linen-shirts' })
  })
})

describe('the menu in the categories’ order', () => {
  const items = ['/men/new-in', '/men/linen-shirts', '/journal', '/men/oxford-shirts?size=M', '/men/denim-shirts'].map((href) => ({ href }))
  const order = ['/men/oxford-shirts', '/men/denim-shirts', '/men/linen-shirts']

  it('puts the links to categories in order and leaves the others where they are', () => {
    expect(menuInCategoryOrder(items, order).map((item) => item.href)).toEqual(['/men/new-in', '/men/oxford-shirts?size=M', '/journal', '/men/denim-shirts', '/men/linen-shirts'])
  })
  it('is the same list when nothing moves', () => {
    const arranged = menuInCategoryOrder(items, order)
    expect(menuInCategoryOrder(arranged, order)).toBe(arranged)
    expect(menuInCategoryOrder(items, [])).toBe(items)
  })
})

describe('the menus without a collection that was removed', () => {
  it('leave out its filtered views, and a panel’s photograph that leads to it', () => {
    const menus = startingDocument('settings.menus')
    const photo = { src: '/images/a.jpg', alt: 'A shirt', width: 4, height: 5 }
    const men = [
      { label: 'White linen', href: '/men/linen-shirts?colour=white' },
      { label: 'Home', href: '/', panel: { kind: 'photo' as const, photo, text: 'Linen', link: { label: 'Shop linen', href: '/men/linen-shirts?sort=new' } } },
    ]
    const [only, ...rest] = menusWithout({ ...menus, nav: { ...menus.nav, men } }, '/men/linen-shirts').nav.men
    expect(rest).toEqual([])
    expect(only).toEqual({ label: 'Home', href: '/', panel: { kind: 'none' } })
  })
})
