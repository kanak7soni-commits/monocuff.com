/**
 * Which links of the stored menus the shop shows, and where (Site, Menus and footer). Pure: the
 * shop's settings read, the header, the footer and the unit tests share it.
 */

import type { LinkShows, MenusSettings } from './settings'

type Shown = { show?: LinkShows }

/** The links for one kind of screen: computers (the menu row, the footer's columns) or phones (the phone menu, the footer's accordions). */
export function linksOn<Link extends Shown>(screen: 'computers' | 'phones', links: readonly Link[]): Link[] {
  return links.filter((link) => !link.show || link.show === 'all' || link.show === screen)
}

/** The menus with only the links `keep` accepts, in every menu and footer column; a column left with no link goes too. */
export function menusKeeping(menus: MenusSettings, keep: (link: { href: string } & Shown) => boolean): MenusSettings {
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

/** The menus as the shop reads them: without the links kept hidden. */
export function menusOnShop(menus: MenusSettings): MenusSettings {
  return menusKeeping(menus, (link) => link.show !== 'hidden')
}
