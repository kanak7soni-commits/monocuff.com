/**
 * Unfinished drafts: what Save draft accepts before a page, story or document is ready to publish,
 * and how the preview draws one. A draft may miss anything the full checks (./checks.ts) ask for;
 * what it may not hold is an address of a kind the shop never links to, or a value that is not the
 * editor's at all. The full checks run when it is published. Pure (tests/unit/drafts.test.ts).
 */

import { itemText, linksIn, rowCells } from '@/content/text'
import type { Block, Figure } from '@/content/types'
import { isBuiltInImage } from '@/lib/images'
import type { z } from 'zod'
import type { CollectionsDocument, HomeDocument, PageDocument, StoryDocument } from './content'
import type { MenusSettings } from './settings'
import { HREF_PROBLEM, hrefShapeAllowed, isPhotoAddress } from './fields'

/** The most a draft holds, as JSON: far over what the longest page allowed takes. */
export const DRAFT_MAX = 600_000

const UNFINISHED_KINDS = ['https', 'tel', 'mailto']

/**
 * Whether an address is of a kind the shop never links to ("javascript:", "data:", "http:", or
 * "//other.example"): refused even in a draft. A half-written one ("help/ret", "https://") is only
 * unfinished.
 */
export function unsafeAddress(href: string): boolean {
  // Browsers drop spaces and control characters before reading the kind.
  const value = href.replace(/[\u0000-\u0020]/g, '')
  if (!value || hrefShapeAllowed(value)) return false
  if (/^[/\\]{2}/.test(value) || /^\/\\/.test(value)) return true
  const kind = /^([^/?#:]*):/.exec(value)?.[1]
  return kind !== undefined && !UNFINISHED_KINDS.includes(kind.toLowerCase())
}

/** Every address in a draft that may not be saved, by its field's path: links on their own, links in words, and photographs from elsewhere. */
export function unsafeAddresses(value: unknown): Record<string, string> {
  const problems: Record<string, string> = {}
  const walk = (at: unknown, path: string, key: string) => {
    if (typeof at === 'string') {
      if (key === 'href' && unsafeAddress(at)) problems[path] = HREF_PROBLEM
      else if (key === 'src' && at.trim() && !isPhotoAddress(at.trim())) problems[path] = 'Choose a photograph from the library.'
      else if (linksIn(at).some((link) => unsafeAddress(link.href))) problems[path] = `A link in this text cannot be used. ${HREF_PROBLEM}`
      return
    }
    if (at && typeof at === 'object') for (const [name, item] of Object.entries(at)) walk(item, path ? `${path}.${name}` : name, name)
  }
  walk(value, '', '')
  return problems
}

/** A value no longer than a draft may be. */
const withinDraft = (value: unknown) => JSON.stringify(value).length <= DRAFT_MAX

/** Whether a value with these problems is only unfinished: its words may be empty or too long and its choices unmade, but nothing is of another type and no section is of an unknown kind. */
export function onlyUnfinished(problems: readonly { code?: string }[], value: unknown): boolean {
  return withinDraft(value) && !problems.some(({ code }) => code === 'invalid_type' || code === 'invalid_union')
}

/** Whether an unfinished value still has the editor's shape. Anything else was not sent by the editor, and could not be opened in it again. */
export function editorShape(schema: z.ZodType, input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !withinDraft(input)) return false
  return onlyUnfinished(schema.safeParse(input).error?.issues ?? [], input)
}

/* ───────────────────────── The preview of an unfinished draft ───────────────────────── */

/** A photograph the shop can draw: one from the library, with its size. */
function drawable(photo: { src?: string; width?: number; height?: number } | undefined): boolean {
  if (!photo?.src || !isPhotoAddress(photo.src)) return false
  return isBuiltInImage(photo.src) || Boolean(photo.width && photo.height)
}

/** The sections with something to show: an empty one, and a photograph not chosen yet, are left out. */
export function drawableBlocks(blocks: readonly Block[]): Block[] {
  return blocks.flatMap((block): Block[] => {
    switch (block.type) {
      case 'list': {
        const items = block.items.filter((item) => itemText(item).trim())
        return items.length ? [{ ...block, items }] : []
      }
      case 'table': {
        const rows = block.rows.filter((row) => rowCells(row).some((cell) => cell.trim()))
        return rows.length ? [{ ...block, rows }] : []
      }
      case 'dl': {
        const items = block.items.filter((item) => item.term.trim() || item.text.trim())
        return items.length ? [{ ...block, items }] : []
      }
      case 'faq': {
        const items = block.items.filter((item) => item.question.trim())
        return items.length ? [{ ...block, items }] : []
      }
      case 'image':
        return drawable(block) ? [block] : []
      case 'gallery': {
        const images = block.images.filter(drawable)
        if (images.length < 2) return images.map((figure): Block => ({ type: 'image', layout: 'aside', ...figure }))
        return [{ ...block, images }]
      }
      case 'product':
        return block.slug ? [block] : []
      case 'button':
        return block.label.trim() && hrefShapeAllowed(block.href) ? [block] : []
      case 'products':
        return (block.from === 'picked' ? block.slugs.length : block.collection) ? [block] : []
      case 'sizeChart':
        return [block]
      default:
        return block.text.trim() ? [block] : []
    }
  })
}

/** A page's draft as its preview draws it: what there is, without its unfinished parts. */
export function drawablePage(page: PageDocument): PageDocument {
  return {
    ...page,
    actions: page.actions?.filter((action) => action.label.trim() && hrefShapeAllowed(action.href)),
    hero: drawable(page.hero) ? page.hero : undefined,
    blocks: drawableBlocks(page.blocks as Block[]) as PageDocument['blocks'],
  }
}

/** A story's draft as its preview draws it; without a main photograph the article opens with its words. */
export function drawableStory(story: StoryDocument, today: string): StoryDocument {
  return {
    ...story,
    date: story.date || today,
    hero: drawable(story.hero) ? story.hero : { ...story.hero, src: '' },
    teaser: drawable(story.teaser) ? story.teaser : undefined,
    blocks: drawableBlocks(story.blocks as Block[]) as StoryDocument['blocks'],
  }
}

/** The home page's draft as its preview draws it: until a photograph is chosen, the first screen keeps the one on the shop. */
export function drawableHome(home: HomeDocument, published: HomeDocument): HomeDocument {
  const photo = <P extends Pick<Figure, 'src' | 'width' | 'height'>>(value: P | undefined) => (drawable(value) ? value : undefined)
  const feature = home.categoryFeature
  return {
    ...home,
    hero: photo(home.hero) ?? published.hero,
    phoneHero: photo(home.phoneHero) ?? published.phoneHero,
    categoryFeature: { ...feature, photo: photo(feature.photo) },
    making: home.making && { ...home.making, photo: photo(home.making.photo) },
    services: home.services && { ...home.services, rows: home.services.rows.filter((row) => row.name.trim() || row.text.trim()) },
    sections: home.sections?.map((section) => (section.type === 'words' ? { ...section, photo: photo(section.photo) } : section)),
  }
}

/** The collection words' draft as its previews draw it: a Shop the look or a picture without its photograph is left out. */
export function drawableCollections(words: CollectionsDocument): CollectionsDocument {
  const pictures = words.pictures && Object.fromEntries(Object.entries(words.pictures).filter(([, picture]) => drawable(picture)))
  return { ...words, lookRows: words.lookRows.filter((row) => drawable(row.image)), ...(pictures ? { pictures } : {}) }
}

/** The menus' draft as its preview draws them: a link without its text or address, and a panel without its photograph, are left out. */
export function drawableMenus(menus: MenusSettings): MenusSettings {
  const whole = <L extends { label: string; href: string }>(links: readonly L[]) => links.filter((link) => link.label.trim() && hrefShapeAllowed(link.href))
  return {
    ...menus,
    nav: { ...menus.nav, men: whole(menus.nav.men).map((item) => (item.panel?.kind === 'photo' && !drawable(item.panel.photo) ? { ...item, panel: undefined } : item)) },
    menuLinks: whole(menus.menuLinks),
    popularSearches: menus.popularSearches.filter((search) => search.label.trim() && search.query.trim()),
    social: menus.social.filter((page) => hrefShapeAllowed(page.href)),
    footer: { ...menus.footer, columns: menus.footer.columns.map((column) => ({ ...column, links: whole(column.links) })), acceptedPayments: menus.footer.acceptedPayments.filter((mark) => mark.trim()) },
  }
}
