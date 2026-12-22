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
