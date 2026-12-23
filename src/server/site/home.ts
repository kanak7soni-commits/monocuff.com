import 'server-only'

import { makingBandWith, photoCredit, servicesWith } from '@/content/campaign'
import type { JournalStory } from '@/content/types'
import type { HomeDocument, HomeItemsSection, HomeMakingBand, HomeSection, HomeServicesBand, HomeWordsSection } from '@/lib/site/content'
import { factValues } from '@/lib/site/facts'
import { addressShown, homeSections, introFor, journalBand, linkShown, NEW_IN_SHOWN, newInItems, primaryLink, secondaryLink, shownPicks, type HomeLink, type ShownAddresses } from '@/lib/site/home'
import { photographCreditLine } from '@/lib/site/media'
import type { ShopScope, Side } from '@/lib/sides'
import { store } from '@/theme/store'
import { getCategories, hasNewItems, listProducts, type ProductCardData } from '../catalog'
import { getStandingCollection, shopLink } from '../standing-collections'
import { getDocument, getMedia, getSettings } from './index'
import { shownAddresses, shownProductSlugs, shownStories } from './shown'

/**
 * The site's content the home pages read, whatever the side: both sides' documents and the stories
 * shown (the journal section), facts filled in. The shop's page reads it together
 * with the address, never after it: Next.js keeps one shell for /[side], and that shell's saved reads
 * hold what both pages read, so it must carry the tags of all of it. Then publishing either page or
 * a story expires that shell as well as /women and /men, and the first visit after a change
 * already shows it (src/server/site/README.md, "Publishing shows at once").
 */
export async function homeContent(): Promise<{ women: HomeDocument; men: HomeDocument }> {
  // The library too: the credits under the photographs (`photographCredit`) follow it.
  const [women, men] = await Promise.all([getDocument('home.women'), getDocument('home.men'), shownStories(), getMedia()])
  return { women, men }
}

/**
 * The credit under a photograph on the home pages (the hero): for one from the
 * library, the "Photograph by" written in Site, Photographs; for a built-in one, its photographer
 * from src/data/images.json, or "Image for illustration purposes only." for a generated
 * stand-in (`photoCredit`). None for generic stock or the store's own photographs. Cached reads
 * only, so the home pages stay in the static shell.
 */
export async function photographCredit(src: string, storeName: string): Promise<string | null> {
  const uploaded = (await getMedia()).find((photo) => photo.src === src)
  return uploaded ? photographCreditLine(uploaded.credit, [storeName, store.name]) : photoCredit(src)
}

/*
 * A home page's picks as the shop shows them now (spec/SIDES.md §5, §5.1, §5.4): the editor's
 * choices that are shown (src/lib/site/shown.ts decides), and the stand-in for each one that is not.
 * The shop's page and the staff preview both read through this, so the preview shows what the
 * shop will. Built only from cached reads, so the home pages stay in the static shell.
 */

/** A section of words as the page draws it: a link to somewhere not shown left out, and the photograph's credit. */
export type WordsBand = Omit<HomeWordsSection, 'primary' | 'secondary'> & { primary: HomeLink | null; secondary: HomeLink | null; credit: string | null }

/** Why choose us as the page draws it, with the credit of the photograph beside it. */
export type MakingBand = HomeMakingBand & { type: 'making'; credit: string | null }

/** Services as the page draws it: a row whose page is not shown stands without its link. */
export type ServicesBand = HomeServicesBand & { type: 'services' }

/** The picture beside Shop by category: a product's main photograph (the owner's, or its stand-in), or a photograph with its caption and link. */
export type CategoryPicture =
  | { slug: string; position?: string; standIn: boolean }
  | { photo: NonNullable<HomeDocument['categoryFeature']['photo']>; caption: string | null; link: HomeLink | null; credit: string | null }

/** A row of items as the page draws it, with the cards of the items shown now (at least one). */
export type ItemsRow = Pick<HomeItemsSection, 'type' | 'heading' | 'text'> & { link: HomeLink | null; products: ProductCardData[] }

export interface HomePicks {
  /** The look's pieces shown, in order: none leaves the caption alone. */
  look: string[]
  /** New in's items: the owner's choice, then the newest; none while the section or the collection is hidden, or nothing is new. */
  newIn: ProductCardData[]
  /** The picture beside Shop by category, or none (the index then takes the full width). */
  feature: CategoryPicture | null
  /** The page's one filled button: the editor's, or `shopLink` ("Shop new arrivals") when its address is not shown, or is New in with no items; none when there is no button. */
  primary: (HomeLink & { standIn: boolean }) | null
  /** The second link in the words for this state, or none when its address is not shown. */
  secondary: HomeLink | null
  /** The paragraph in the words for this state. */
  intro: string
  /** The journal band: its lead and the rows beside it. */
  journal: { lead: JournalStory | null; rows: JournalStory[] }
  /** The sections below the first screen that show, in order. */
  sections: ({ type: 'categories' | 'fabric' | 'journal' } | MakingBand | ServicesBand | WordsBand | ItemsRow)[]
}

const creditOf = async (photo: { src: string } | undefined) => (photo ? photographCredit(photo.src, (await getSettings()).store.name) : null)

/** New in's items as the page shows them: the owner's choice still on the shop, then the newest. */
async function newInShown(home: HomeDocument, side: Side, shown: ReadonlySet<string>, scope: ShopScope): Promise<ProductCardData[]> {
  const { shown: on = true, picks = [], count = NEW_IN_SHOWN } = home.newIn ?? {}
  if (!on || (await getStandingCollection('new-in')).hidden) return []
  // As many more as there are choices, so the newest still fill the section when some of them are chosen.
  const newest = await listProducts({ side, isNew: true, limit: count + picks.length }, scope)
  if (!picks.length) return newest
  const slugs = newInItems(picks, shown, newest.map((product) => product.slug), count)
  return slugs.length ? listProducts({ side, slugs }, scope) : []
}

/** The picture beside Shop by category as the page shows it: a product off the shop gives way to its stand-in. */
async function categoryPicture(feature: HomeDocument['categoryFeature'], side: Side, addresses: ShownAddresses, scope: ShopScope): Promise<CategoryPicture | null> {
  if (feature.show === 'none') return null
  if (feature.show === 'photo') {
    if (!feature.photo) return null
    return { photo: feature.photo, caption: feature.caption ?? null, link: linkShown(feature.link, addresses), credit: await creditOf(feature.photo) }
  }
  if (addresses.products.has(feature.slug)) return { slug: feature.slug, position: feature.position, standIn: false }
  const standIn = await featureStandIn(side, addresses.products, scope)
  return standIn ? { slug: standIn, standIn: true } : null
}

/**
 * A section as the page shows it now, or null while it is hidden or has nothing left to show. A row of
 * items has those chosen that are still shown, in their order, or the category's newest.
 */
async function sectionShown(section: HomeSection, home: HomeDocument, side: Side, addresses: ShownAddresses, scope: ShopScope): Promise<HomePicks['sections'][number] | null> {
  if (!section.shown) return null
  if (section.type === 'words') {
    return { ...section, primary: linkShown(section.primary, addresses), secondary: linkShown(section.secondary, addresses), credit: await creditOf(section.photo) }
  }
  if (section.type === 'making') {
    // A value stored before the section was editable reads as the starting words.
    const starting = makingBandWith(factValues(await getSettings()))
    const making: HomeMakingBand = home.making ?? starting
    // A title about WhatsApp has no words while the shop does not offer it: the shop's own then stands.
    return { type: section.type, ...making, title: making.title || starting.title, credit: await creditOf(making.photo) }
  }
  if (section.type === 'services') {
    const starting = servicesWith(factValues(await getSettings()))
    const services = home.services ?? starting
    if (!services.rows.length && !services.assistance.shown) return null
    return { type: section.type, ...services, title: services.title || starting.title, rows: services.rows.map((row) => (row.href && addressShown(row.href, addresses) ? row : { ...row, href: undefined })) }
  }
  if (section.type === 'items') {
    const picked = section.from === 'picked' ? shownPicks(section.products, addresses.products) : []
    const products =
      section.from === 'category'
        ? // A category's newest; a hand-picked collection keeps its own order.
          await listProducts({ side, category: section.category, sort: (await getCategories(side, scope)).find((c) => c.slug === section.category)?.picked ? 'recommended' : 'new', limit: section.count }, scope)
        : picked.length
          ? await listProducts({ side, slugs: picked }, scope)
          : []
    return products.length ? { type: section.type, heading: section.heading, text: section.text, link: linkShown(section.link, addresses), products } : null
  }
  return { type: section.type }
}

/**
 * The stand-in for the photograph beside Shop by category (SIDES.md §5.4): the newest piece shown
 * in the first category of the index that holds one, cropped at the centre.
 */
async function featureStandIn(side: Side, shown: ReadonlySet<string>, scope: ShopScope): Promise<string | null> {
  const categories = (await getCategories(side, scope)).filter((c) => c.count > 0)
  for (const category of categories) {
    const newest = await listProducts({ side, category: category.slug, sort: 'new', limit: 12 }, scope)
    const piece = newest.find((p) => shown.has(p.slug))
    if (piece) return piece.slug
  }
  return null
}

/** The addresses the page's buttons and links may lead to: those shown on the shop, but for New in while it has no items. */
async function pageAddresses(side: Side, scope: ShopScope): Promise<ShownAddresses> {
  const [addresses, arrivals] = await Promise.all([shownAddresses(scope), hasNewItems(side, scope)])
  if (arrivals || !addresses.collections) return addresses
  return { ...addresses, collections: new Set([...addresses.collections].filter((path) => path !== `/${side}/new-in`)) }
}

/**
 * The picks of a side's home page (published, or a draft for the preview), shown as the shop sells
 * in `scope` (the live scope on the shop; the proposed one in the office's preview of a side turned
 * off or on, SIDES.md §20.8).
 */
export async function homePicks(side: Side, home: HomeDocument, scope: ShopScope): Promise<HomePicks> {
  const [slugs, stories, addresses] = await Promise.all([shownProductSlugs(scope), shownStories(scope), pageAddresses(side, scope)])
  const shown = new Set(slugs)
  const [newIn, feature, standIn, sections] = await Promise.all([
    newInShown(home, side, shown, scope),
    categoryPicture(home.categoryFeature, side, addresses, scope),
    shopLink(side, scope),
    Promise.all(homeSections(home.sections).map((section) => sectionShown(section, home, side, addresses, scope))),
  ])
  return {
    look: shownPicks(home.look, shown),
    newIn,
    feature,
    primary: primaryLink(home.primary, standIn, addresses),
    secondary: secondaryLink(home.secondary, home.secondaryOneSide, scope, addresses),
    intro: introFor(home.intro, home.introOneSide, scope),
    journal: journalBand(home.journal, stories, side, home.journalCount),
    sections: sections.filter((section) => section !== null),
  }
}
