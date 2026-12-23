import 'server-only'

import { refused } from '@/lib/admin-result'
import { listed } from '@/lib/pay-methods'
import { documentDefinition } from '@/lib/site/documents'
import { menusLeading, menuWithCategory } from '@/lib/site/catalogue'
import { pagePath } from '@/lib/site/links'
import { footerWithLink, menusOnShop } from '@/lib/site/menus'
import type { MenusSettings } from '@/lib/site/settings'
import { readCategoryPaths } from '../../listing-paths'
import { readOpenAddresses } from '../../open-addresses'
import { pageRow } from '../../site/rows'
import { can } from '../permissions'
import { refusalFor } from '../session'
import { amendDocument, readDocument } from './documents'
import { checkFor, currentFacts, readableTitle, type Actor, type SiteResult } from './engine'

/*
 * The links the office puts in the menus for the owner: a new category's (./categories.ts) and a
 * published page's ("Add to the menu", "Add to the footer" in Site, Pages).
 */

/**
 * Changes the menus on the shop, and a draft of them that is waiting, through the engine (versioned,
 * audited, the shop's header follows): the draft itself is not published. `change` returns null when
 * there is nothing to change; menus that would no longer pass their checks are left as they are. A
 * link already in them that leads nowhere does not stop the change (`before`).
 */
export async function changeMenus(actor: Actor, change: (menus: MenusSettings) => MenusSettings | null): Promise<{ ok: true; changed: boolean } | { ok: false; message: string }> {
  if (!can(actor.role, 'content.edit')) return { ok: false, message: refusalFor('content.edit') }
  const { published } = await readDocument('settings.menus')
  const next = change(published)
  if (next) {
    const { schema, copy, facts } = documentDefinition('settings.menus')
    const verdict = await checkFor({ publish: true }, schema, next, { copy, factsAllowed: facts, before: published })
    if (!verdict.ok) return { ok: false, message: (verdict.fieldErrors ? Object.values(verdict.fieldErrors)[0] : undefined) ?? verdict.message }
  }
  const { changed } = await amendDocument(actor, 'settings.menus', change)
  // A change only to the draft is not on the shop yet, so nothing is said of it.
  return { ok: true, changed: changed && next !== null }
}

const MENU_NAMES = { menu: 'the menu', phone: 'the phone menu', footer: 'the footer' } as const

/** Which lists of these menus link to an address, or to a filtered view of it ("the menu", "the footer"). */
function listsLinking(menus: MenusSettings, path: string): string[] {
  const where: string[] = []
  const leads = (link: { href: string }) => pagePath(link.href) === path
  if (menus.nav.men.some((l) => leads(l) || (l.panel?.kind === 'photo' && leads(l.panel.link)))) where.push(MENU_NAMES.menu)
  if (menus.menuLinks.some(leads)) where.push(MENU_NAMES.phone)
  if (menus.footer.columns.some((c) => c.links.some(leads))) where.push(MENU_NAMES.footer)
  return where
}

export interface MenuLinks {
  /** Every list of the menus that links to it: "the menu", "the phone menu", "the footer". */
  lists: string[]
  /** Those whose link customers find while its page is in the shop: not one kept hidden (Hide this link). */
  shown: string[]
}

/** Whether the menus on the shop link to an address, or to a filtered view of it, and from where. */
export async function menuLinksTo(path: string): Promise<MenuLinks> {
  const [{ published }, open] = await Promise.all([readDocument('settings.menus'), readOpenAddresses(null)])
  return { lists: listsLinking(published, path), shown: listsLinking(menusLeading(menusOnShop(published), open.add(path)), path) }
}

/**
 * What a collection's own screen says of the links to it, `waiting` while the collection is hidden: from
 * where customers find it, or what keeps them from finding it and what Menus and footer is opened for
 * then ("To add a link").
 */
export function linksSentence({ lists, shown }: MenuLinks, waiting: boolean): { says: string; to?: string } {
  if (shown.length) return { says: `Linked from ${listed(shown, 'and')}${waiting ? ' once it is shown' : ''}.` }
  if (lists.length > 1) return { says: `Its links in ${listed(lists, 'and')} are hidden.`, to: 'To show the links' }
  return lists.length ? { says: `Its link in ${lists[0]} is hidden.`, to: 'To show the link' } : { says: 'It is not linked from the menus.', to: 'To add a link' }
}

/** What a message says of the links customers find to a page once it is shown: `links` ("its menu links", or "" for none), and a `note` while no menu links to it, or its link there is hidden. */
export async function linksFound(path: string): Promise<{ links: string; note: string }> {
  const { lists, shown } = await menuLinksTo(path)
  const inMenu = (where: string[]) => where.some((list) => list !== MENU_NAMES.footer)
  if (inMenu(shown)) return { links: 'its menu links', note: '' }
  return {
    links: shown.length ? 'its footer link' : '',
    note: inMenu(lists) ? ' Its menu link is hidden. To show it, open Site, Menus and footer.' : ' It has no menu link of its own yet. To add one, open Site, Menus and footer.',
  }
}

export type MenuPlace = 'menu' | 'footer'

/** Adds a link to the menu (a collection's after the last of them, any other before Sale) or to the footer, unless it has one. */
export async function addMenuLink(actor: Actor, link: { label: string; href: string }, place: MenuPlace) {
  const collections = await readCategoryPaths()
  return changeMenus(actor, (menus) => {
    if (place === 'footer') return footerWithLink(menus, link)
    const men = menuWithCategory(menus.nav.men, link, collections.includes(link.href) ? collections : [])
    return men === menus.nav.men ? null : { ...menus, nav: { ...menus.nav, men } }
  })
}

/** The menus a published page could still be added to with one press. */
export async function menusWithoutPage(path: string): Promise<MenuPlace[]> {
  const { lists } = await menuLinksTo(path)
  return (['footer', 'menu'] as const).filter((place) => !lists.includes(MENU_NAMES[place]))
}

/** Adds a link to a published page, under its title: in the menu before Sale, or in the footer's column of pages like it. The owner moves or renames it in Menus and footer. */
export async function linkPageInMenus(actor: Actor, id: number, place: MenuPlace): Promise<SiteResult> {
  if (!can(actor.role, 'content.edit')) return refused(refusalFor('content.edit'))
  const page = await pageRow(id)
  if (!page) return refused('This page could not be found. Please reload the page.')
  if (page.status !== 'published') return refused('Publish the page first, then add a link to it.')
  const label = readableTitle(page.published, await currentFacts()) ?? page.href
  const where = MENU_NAMES[place]
  const result = await addMenuLink(actor, { label, href: page.href }, place)
  if (!result.ok) return refused(`The page could not be added to ${where}. ${result.message} You can add it in Menus and footer.`)
  return { ok: true, version: page.version, message: result.changed ? `Added to ${where} as “${label}”. Move or rename the link in Menus and footer.` : `This page is already in ${where}.` }
}
