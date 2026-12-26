/**
 * Which links of the stored menus the shop shows, and where (Site, Menus and footer). Pure: the
 * shop's settings read, the header, the footer and the unit tests share it.
 */

import { FOOTER_COLUMNS_MAX } from './fields'
import type { LinkShows, MenusSettings } from './settings'

type Shown = { show?: LinkShows }

/** The links for one kind of screen: computers (the menu row, the footer's columns) or phones (the phone menu, the footer's accordions). */
export function linksOn<Link extends Shown>(screen: 'computers' | 'phones', links: readonly Link[]): Link[] {
  return links.filter((link) => !link.show || link.show === 'all' || link.show === screen)
}

/** The menus with only the links `keep` accepts, in every menu and footer column; a column left with no link goes too. */
export function menusKeeping(menus: MenusSettings, keep: (link: { href: string; label: string } & Shown) => boolean): MenusSettings {
  return {
    ...menus,
    nav: { women: menus.nav.women.filter(keep), men: menus.nav.men.filter(keep) },
    menuLinks: menus.menuLinks.filter(keep),
    footer: {
      ...menus.footer,
      columns: menus.footer.columns.map((column) => ({ ...column, links: column.links.filter(keep) })).filter((column) => column.links.length > 0),
    },
  }
}

/** The menus as the shop reads them: without the links kept hidden, those left without words (a label that is only the CIN, once the CIN is cleared), or the words of a newsletter that is not offered. */
export function menusOnShop(menus: MenusSettings): MenusSettings {
  const shown = menusKeeping(menus, (link) => link.show !== 'hidden' && link.label.trim() !== '')
  const { newsletter } = shown.footer
  return newsletter.on ? shown : { ...shown, footer: { ...shown.footer, newsletter: { on: false, title: '', text: '' } } }
}

/**
 * The menus with a link in the footer, at the end of the column that holds most links to the same part
 * of the site ("/help/…" beside the help pages); with none like it, in the shortest, or, for a
 * collection, in a column of their own, Shop, placed first while the footer has room for one. Null
 * when the footer links to it already.
 */
export function footerWithLink(menus: MenusSettings, link: { label: string; href: string }): MenusSettings | null {
  const { columns } = menus.footer
  if (columns.some((column) => column.links.some((l) => l.href === link.href))) return null
  const part = (href: string) => href.split('/')[1]
  const alike = columns.map((column) => column.links.filter((l) => part(l.href) === part(link.href)).length)
  const most = Math.max(0, ...alike)
  if (most === 0 && part(link.href) === 'men' && columns.length < FOOTER_COLUMNS_MAX) return { ...menus, footer: { ...menus.footer, columns: [{ title: 'Shop', links: [link] }, ...columns] } }
  const lengths = columns.map((column) => column.links.length)
  const at = most > 0 ? alike.indexOf(most) : lengths.indexOf(Math.min(...lengths))
  return { ...menus, footer: { ...menus.footer, columns: columns.map((column, index) => (index === at ? { ...column, links: [...column.links, link] } : column)) } }
}
