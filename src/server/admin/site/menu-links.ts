import 'server-only'

import { refused } from '@/lib/admin-result'
import { documentDefinition } from '@/lib/site/documents'
import { menuWithCategory } from '@/lib/site/catalogue'
import { pagePath } from '@/lib/site/links'
import { footerWithLink } from '@/lib/site/menus'
import type { MenusSettings } from '@/lib/site/settings'
import { readCategoryPaths } from '../../listing-paths'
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
 * there is nothing to change; menus that would no longer pass their checks are left as they are.
 */
export async function changeMenus(actor: Actor, change: (menus: MenusSettings) => MenusSettings | null): Promise<{ ok: true; changed: boolean } | { ok: false; message: string }> {
  if (!can(actor.role, 'content.edit')) return { ok: false, message: refusalFor('content.edit') }
  const next = change((await readDocument('settings.menus')).published)
  if (next) {
    const { schema, copy, facts } = documentDefinition('settings.menus')
    const verdict = await checkFor({ publish: true }, schema, next, { copy, factsAllowed: facts })
    if (!verdict.ok) return { ok: false, message: (verdict.fieldErrors ? Object.values(verdict.fieldErrors)[0] : undefined) ?? verdict.message }
  }
  const { changed } = await amendDocument(actor, 'settings.menus', change)
  // A change only to the draft is not on the shop yet, so nothing is said of it.
  return { ok: true, changed: changed && next !== null }
}

const MENU_NAMES = { menu: 'the menu', phone: 'the phone menu', footer: 'the footer' } as const

/** Whether the menus on the shop link to an address, or to a filtered view of it, and from which of their lists ("the menu", "the footer"). */
export async function menuLinksTo(path: string): Promise<string[]> {
  const { published: value } = await readDocument('settings.menus')
  const where: string[] = []
  const leads = (link: { href: string }) => pagePath(link.href) === path
  if (value.nav.men.some((l) => leads(l) || (l.panel?.kind === 'photo' && leads(l.panel.link)))) where.push(MENU_NAMES.menu)
  if (value.menuLinks.some(leads)) where.push(MENU_NAMES.phone)
  if (value.footer.columns.some((c) => c.links.some(leads))) where.push(MENU_NAMES.footer)
  return where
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
  const linked = await menuLinksTo(path)
  return (['footer', 'menu'] as const).filter((place) => !linked.includes(MENU_NAMES[place]))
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
