/**
 * Which words of each document are which, for the copy checks (./copy-checks.ts): the paths of the
 * form fields, and where links may go. One function per kind of document; `copyFieldsFor(key, value)`
 * picks it for a document key.
 */

import type { Block, OneSideWording } from '@/content/types'
import type { CollectionsDocument, FabricsIndexDocument, HomeDocument, HomeMakingBand, HomeSection, HomeServicesBand, JournalIndexDocument, PageDocument, StoryDocument } from './content'
import type { CopyField } from './copy-checks'
import type { AnnouncementSettings, AnnouncementWords, MenusSettings, StoreSettings } from './settings'
import type { WordingSettings } from './wording'

type Photo = { src: string; width?: number; height?: number; alt: string }
type Figure = Photo & { title?: string; caption?: string; titleOneSide?: OneSideWording; captionOneSide?: OneSideWording }

/** A field's one-side versions ("Wording for one side", spec/SIDES.md §12.2), checked as the field is: `${path}.women`, `${path}.men`. */
export function oneSideFields(wording: OneSideWording | undefined, path: string, field: Omit<CopyField, 'path' | 'text'>): CopyField[] {
  return (['women', 'men'] as const).flatMap((side) => (wording?.[side] ? [{ ...field, path: `${path}.${side}`, text: wording[side]! }] : []))
}

/** A photograph's address (it must be in the library, with its size) and its description. */
export function photoFields(photo: Photo, path: string): CopyField[] {
  return [
    { path: `${path}.src`, text: photo.src, kind: 'photo', photo: { width: photo.width, height: photo.height } },
    { path: `${path}.alt`, text: photo.alt, kind: 'alt' },
  ]
}

function figureFields(figure: Figure, path: string): CopyField[] {
  return [
    ...photoFields(figure, path),
    ...(figure.title ? [{ path: `${path}.title`, text: figure.title, kind: 'text' as const }] : []),
    ...oneSideFields(figure.titleOneSide, `${path}.titleOneSide`, { kind: 'text' }),
    ...(figure.caption ? [{ path: `${path}.caption`, text: figure.caption, kind: 'text' as const }] : []),
    ...oneSideFields(figure.captionOneSide, `${path}.captionOneSide`, { kind: 'text' }),
  ]
}

/**
 * A page's or story's sections.
 */
export function blockFields(blocks: readonly Block[], prefix: string): CopyField[] {
  return blocks.flatMap((block, index): CopyField[] => {
    const at = `${prefix}.${index}`
    switch (block.type) {
      case 'p':
      case 'note':
        return [{ path: `${at}.text`, text: block.text, kind: 'text', links: true }, ...oneSideFields(block.oneSide, `${at}.oneSide`, { kind: 'text', links: true })]
      case 'h2':
      case 'h3':
        return [{ path: `${at}.text`, text: block.text, kind: 'text' }, ...oneSideFields(block.oneSide, `${at}.oneSide`, { kind: 'text' })]
      case 'list':
        // A plain point is checked at items.<i>; a point with a condition or one-side wording at items.<i>.text.
        return block.items.flatMap((item, i): CopyField[] =>
          typeof item === 'string'
            ? [{ path: `${at}.items.${i}`, text: item, kind: 'text', links: true }]
            : [
                { path: `${at}.items.${i}.text`, text: item.text, kind: 'text', links: true },
                ...oneSideFields(item.oneSide, `${at}.items.${i}.oneSide`, { kind: 'text', links: true }),
              ],
        )
      case 'table':
        return [
          { path: `${at}.caption`, text: block.caption, kind: 'text' },
          ...block.head.map((cell, i): CopyField => ({ path: `${at}.head.${i}`, text: cell, kind: 'text' })),
          // A plain row's cells are at rows.<r>.<c>; a row with a condition's at rows.<r>.cells.<c>.
          ...block.rows.flatMap((row, r) =>
            (Array.isArray(row) ? row : row.cells).map((cell, c): CopyField => ({ path: Array.isArray(row) ? `${at}.rows.${r}.${c}` : `${at}.rows.${r}.cells.${c}`, text: cell, kind: 'text', links: true })),
          ),
        ]
      case 'dl':
        return block.items.flatMap((item, i): CopyField[] => [
          { path: `${at}.items.${i}.term`, text: item.term, kind: 'text' },
          { path: `${at}.items.${i}.text`, text: item.text, kind: 'text', links: true },
        ])
      case 'faq':
        return block.items.flatMap((item, i): CopyField[] => [
          { path: `${at}.items.${i}.question`, text: item.question, kind: 'text' },
          { path: `${at}.items.${i}.answer`, text: item.answer, kind: 'text', links: true },
        ])
      case 'image':
        return figureFields(block, at)
      case 'gallery':
        return block.images.flatMap((figure, i) => figureFields(figure, `${at}.images.${i}`))
      case 'quote':
        return [
          { path: `${at}.text`, text: block.text, kind: 'text' },
          ...oneSideFields(block.oneSide, `${at}.oneSide`, { kind: 'text' }),
          ...(block.cite ? [{ path: `${at}.cite`, text: block.cite, kind: 'text' as const }] : []),
        ]
      case 'product':
        return [{ path: `${at}.slug`, text: block.slug, kind: 'product' }]
      case 'button':
        return linkFields(block, at)
      case 'products':
        return [
          ...written(`${at}.title`, block.title),
          ...(block.from === 'picked'
            ? block.slugs.map((slug, i): CopyField => ({ path: `${at}.slugs.${i}`, text: slug, kind: 'product' }))
            : block.collection
              ? [{ path: `${at}.collection`, text: block.collection, kind: 'category' as const }]
              : []),
        ]
      case 'sizeChart':
        return []
    }
  })
}

export function pageFields(page: PageDocument): CopyField[] {
  return [
    { path: 'title', text: page.title, kind: 'text' },
    { path: 'description', text: page.description, kind: 'meta' },
    ...oneSideFields(page.descriptionOneSide, 'descriptionOneSide', { kind: 'meta' }),
    ...(page.intro ? [{ path: 'intro', text: page.intro, kind: 'text' as const, links: true }] : []),
    ...oneSideFields(page.introOneSide, 'introOneSide', { kind: 'text', links: true }),
    ...(page.actions ?? []).flatMap((action, i): CopyField[] => [
      { path: `actions.${i}.label`, text: action.label, kind: 'text' },
      { path: `actions.${i}.href`, text: action.href, kind: 'href' },
    ]),
    ...(page.hero ? photoFields(page.hero, 'hero') : []),
    ...blockFields(page.blocks, 'blocks'),
  ]
}

export function storyFields(story: StoryDocument): CopyField[] {
  return [
    { path: 'title', text: story.title, kind: 'text' },
    { path: 'description', text: story.description, kind: 'meta' },
    { path: 'standfirst', text: story.standfirst, kind: 'text' },
    ...figureFields(story.hero, 'hero'),
    ...(story.teaser ? figureFields(story.teaser, 'teaser') : []),
    ...blockFields(story.blocks, 'blocks'),
    ...story.productSlugs.map((slug, i): CopyField => ({ path: `productSlugs.${i}`, text: slug, kind: 'product' })),
  ]
}

export function journalIndexFields(index: JournalIndexDocument): CopyField[] {
  return [
    { path: 'title', text: index.title, kind: 'text' },
    { path: 'description', text: index.description, kind: 'meta' },
    { path: 'intro', text: index.intro, kind: 'text' },
    ...(index.kinds ?? []).map((kind, i): CopyField => ({ path: `kinds.${i}`, text: kind, kind: 'text' })),
  ]
}

export function fabricsIndexFields(index: FabricsIndexDocument): CopyField[] {
  return [
    { path: 'title', text: index.title, kind: 'text' },
    { path: 'description', text: index.description, kind: 'meta' },
    { path: 'intro', text: index.intro, kind: 'text' },
    ...(index.closing ? [{ path: 'closing', text: index.closing, kind: 'text', links: true } as const] : []),
  ]
}

const linkFields = (link: { label: string; href: string }, path: string): CopyField[] => [
  { path: `${path}.label`, text: link.label, kind: 'text' },
  { path: `${path}.href`, text: link.href, kind: 'href' },
]

/** A line that may be left empty, checked when it is written. */
const written = (path: string, text: string | undefined): CopyField[] => (text ? [{ path, text, kind: 'text' }] : [])

/** The picture beside Shop by category: the product, or the photograph with its words and link; only the one in use is checked. */
function categoryPictureFields(feature: HomeDocument['categoryFeature']): CopyField[] {
  if (feature.show === 'none') return []
  if (feature.show !== 'photo') return [{ path: 'categoryFeature.slug', text: feature.slug, kind: 'product', instead: 'the newest product in the first category is shown' }]
  return [
    ...(feature.photo ? photoFields(feature.photo, 'categoryFeature.photo') : []),
    ...written('categoryFeature.caption', feature.caption),
    ...(feature.link ? linkFields(feature.link, 'categoryFeature.link') : []),
  ]
}

export function homeFields(home: HomeDocument): CopyField[] {
  // What is hidden is not on the page: its words, links and picks are checked once it is shown again.
  const shown = (type: HomeSection['type']) => !home.sections?.some((section) => section.type === type && !section.shown)
  const oneSideLinks = (['women', 'men'] as const).flatMap((side) => (home.secondaryOneSide?.[side] ? linkFields(home.secondaryOneSide[side]!, `secondaryOneSide.${side}`) : []))
  return [
    ...photoFields(home.hero, 'hero'),
    // One description, the first photograph's, serves both.
    { path: 'phoneHero.src', text: home.phoneHero.src, kind: 'photo', photo: { width: home.phoneHero.width, height: home.phoneHero.height } },
    ...written('heroTitle', home.heroTitle),
    ...written('label', home.label),
    { path: 'headline.text', text: home.headline.text, kind: 'text' },
    ...written('intro', home.intro),
    ...oneSideFields(home.introOneSide, 'introOneSide', { kind: 'text' }),
    ...(home.primary ? linkFields(home.primary, 'primary') : []),
    ...(home.secondary ? linkFields(home.secondary, 'secondary') : []),
    ...oneSideLinks,
    ...home.look.map((slug, i): CopyField => ({ path: `look.${i}`, text: slug, kind: 'product' })),
    ...Object.entries(home.words ?? {}).flatMap(([key, text]) => written(`words.${key}`, text)),
    ...(home.newIn?.shown === false ? [] : (home.newIn?.picks ?? [])).map((slug, i): CopyField => ({ path: `newIn.picks.${i}`, text: slug, kind: 'product' })),
    ...(shown('categories') ? categoryPictureFields(home.categoryFeature) : []),
    ...(home.making && shown('making') ? makingFields(home.making) : []),
    ...(home.services && shown('services') ? servicesFields(home.services) : []),
    // The journal section's stories must be on the journal.
    ...(shown('journal') ? home.journal : []).map((slug, i): CopyField => ({ path: `journal.${i}`, text: slug, kind: 'story' })),
    ...(home.sections ?? []).flatMap((section, i) => (section.shown ? sectionFields(section, `sections.${i}`) : [])),
  ]
}

/** The words, links, photograph and picks of a section staff added; the shop's own sections hold none in the list. */
function sectionFields(section: HomeSection, path: string): CopyField[] {
  if (section.type === 'words') {
    return [
      { path: `${path}.heading`, text: section.heading, kind: 'text' },
      ...(section.text ? [{ path: `${path}.text`, text: section.text, kind: 'text' as const }] : []),
      ...(section.primary ? linkFields(section.primary, `${path}.primary`) : []),
      ...(section.secondary ? linkFields(section.secondary, `${path}.secondary`) : []),
      ...(section.photo ? photoFields(section.photo, `${path}.photo`) : []),
    ]
  }
  if (section.type === 'items') {
    return [
      { path: `${path}.heading`, text: section.heading, kind: 'text' },
      ...(section.text ? [{ path: `${path}.text`, text: section.text, kind: 'text' as const }] : []),
      ...(section.link ? linkFields(section.link, `${path}.link`) : []),
      ...(section.from === 'picked' ? section.products.map((slug, i): CopyField => ({ path: `${path}.products.${i}`, text: slug, kind: 'product' })) : []),
      ...(section.from === 'category' && section.category ? [{ path: `${path}.category`, text: section.category, kind: 'category' as const }] : []),
    ]
  }
  return []
}

function makingFields(band: HomeMakingBand): CopyField[] {
  return [
    { path: 'making.title', text: band.title, kind: 'text' },
    ...band.facts.flatMap((fact, i): CopyField[] => [
      { path: `making.facts.${i}.title`, text: fact.title, kind: 'text' },
      { path: `making.facts.${i}.text`, text: fact.text, kind: 'text' },
    ]),
    ...(band.beside === 'photo' && band.photo ? photoFields(band.photo, 'making.photo') : []),
  ]
}

function servicesFields(band: HomeServicesBand): CopyField[] {
  return [
    { path: 'services.title', text: band.title, kind: 'text' },
    ...band.rows.flatMap((row, i): CopyField[] => [
      { path: `services.rows.${i}.name`, text: row.name, kind: 'text' },
      { path: `services.rows.${i}.text`, text: row.text, kind: 'text' },
      ...(row.href ? [{ path: `services.rows.${i}.href`, text: row.href, kind: 'href' as const }] : []),
    ]),
    // Hidden, its fields are not on the screen to be put right: checked once it is shown again.
    ...(band.assistance.shown ? [...written('services.assistance.text', band.assistance.text), ...written('services.assistance.whatsappLink', band.assistance.whatsappLink)] : []),
  ]
}

export function collectionsFields(collections: CollectionsDocument): CopyField[] {
  const empty = collections.empty
  const sentence = (value: { before: string; after: string }, path: string): CopyField[] => [
    { path: `${path}.before`, text: value.before, kind: 'text' },
    { path: `${path}.after`, text: value.after, kind: 'text' },
  ]
  return [
    ...Object.entries(collections.introductions).map(([key, text]): CopyField => ({ path: `introductions.${key}`, text, kind: 'text', links: true })),
    ...Object.entries(collections.search ?? {}).flatMap(([key, search]): CopyField[] => [
      { path: `search.${key}.title`, text: search.title ?? '', kind: 'text' },
      { path: `search.${key}.description`, text: search.description ?? '', kind: 'meta' },
    ]),
    ...Object.entries(collections.pictures ?? {}).flatMap(([key, picture]) => photoFields(picture, `pictures.${key}`)),
    // Hidden, a row is not checked until it is shown again.
    ...collections.lookRows.flatMap((row, i): CopyField[] => row.shown === false ? [] : [
      { path: `lookRows.${i}.eyebrow`, text: row.eyebrow, kind: 'text' },
      { path: `lookRows.${i}.title`, text: row.title, kind: 'text' },
      { path: `lookRows.${i}.caption`, text: row.caption, kind: 'text' },
      ...photoFields(row.image, `lookRows.${i}.image`),
      ...row.productSlugs.map((slug, p): CopyField => ({ path: `lookRows.${i}.productSlugs.${p}`, text: slug, kind: 'product' })),
    ]),
    ...(empty
      ? [
          { path: 'empty.title', text: empty.title, kind: 'text' as const },
          ...sentence(empty.category.women, 'empty.category.women'),
          ...sentence(empty.category.men, 'empty.category.men'),
          ...sentence(empty.categoryOneSide.women, 'empty.categoryOneSide.women'),
          ...sentence(empty.categoryOneSide.men, 'empty.categoryOneSide.men'),
          { path: 'empty.newIn', text: empty.newIn, kind: 'text' as const },
          { path: 'empty.saleTitle', text: empty.saleTitle, kind: 'text' as const },
          { path: 'empty.sale', text: empty.sale, kind: 'text' as const },
        ]
      : []),
  ]
}

/** The store's words for search engines: the home page's title and description. */
export function storeFields(store: StoreSettings): CopyField[] {
  return [
    { path: 'description', text: store.description, kind: 'meta' },
    { path: 'titleLine', text: store.titleLine, kind: 'text' },
    ...oneSideFields(store.oneSide.description, 'oneSide.description', { kind: 'meta' }),
    ...oneSideFields(store.oneSide.titleLine, 'oneSide.titleLine', { kind: 'text' }),
  ]
}

/** The words of the usual announcement and of the one for certain days; none of one that is off, when nothing about it is checked. */
export function announcementFields(announcement: AnnouncementSettings): CopyField[] {
  const words = ({ text, shortText, link }: AnnouncementWords, at: string): CopyField[] => [
    { path: `${at}text`, text, kind: 'text' },
    { path: `${at}shortText`, text: shortText, kind: 'text' },
    ...linkFields(link, `${at}link`),
  ]
  const { on, days } = announcement
  return [...(on ? words(announcement, '') : []), ...(days.on ? words(days, 'days.') : [])]
}

/** The standard wording's words and links. The sentence of the error page may hold a link (customer care's telephone). */
export function wordingFields(words: WordingSettings): CopyField[] {
  const { notFound, bag, wishlist, search, error, signIn } = words
  const part = (key: string, value: { heading: string; text: string }): CopyField[] => [
    { path: `${key}.heading`, text: value.heading, kind: 'text' },
    ...sentence(`${key}.text`, value.text),
  ]
  const sentence = (path: string, text: string): CopyField[] => (text ? [{ path, text, kind: 'text', links: true }] : [])
  return [
    ...part('notFound', notFound),
    ...notFound.links.flatMap((link, i) => linkFields(link, `notFound.links.${i}`)),
    ...part('bag', bag),
    ...part('wishlist', wishlist),
    ...sentence('search.text', search.text),
    ...part('error', error),
    ...part('signIn', signIn),
    ...signIn.benefits.map((benefit, i): CopyField => ({ path: `signIn.benefits.${i}`, text: benefit, kind: 'text' })),
  ]
}

export function menusFields(menus: MenusSettings): CopyField[] {
  const list = (items: readonly { label: string; href: string }[], path: string) => items.flatMap((item, i) => linkFields(item, `${path}.${i}`))
  return [
    ...list(menus.nav.women, 'nav.women'),
    ...list(menus.nav.men, 'nav.men'),
    ...menus.nav.men.flatMap(({ panel }, i): CopyField[] => {
      const path = `nav.men.${i}.panel`
      if (panel?.kind === 'product') return [{ path: `${path}.slug`, text: panel.slug, kind: 'product' }]
      if (panel?.kind !== 'photo') return []
      return [...photoFields(panel.photo, `${path}.photo`), { path: `${path}.text`, text: panel.text, kind: 'text' }, ...linkFields(panel.link, `${path}.link`)]
    }),
    ...list(menus.menuLinks, 'menuLinks'),
    ...menus.popularSearches.map((search, i): CopyField => ({ path: `popularSearches.${i}.label`, text: search.label, kind: 'text' })),
    { path: 'footer.newsletter.title', text: menus.footer.newsletter.title, kind: 'text' },
    { path: 'footer.newsletter.text', text: menus.footer.newsletter.text, kind: 'text' },
    ...menus.footer.columns.flatMap((column, c): CopyField[] => [
      { path: `footer.columns.${c}.title`, text: column.title, kind: 'text' },
      ...list(column.links, `footer.columns.${c}.links`),
    ]),
    { path: 'footer.acceptedPaymentsSentence', text: menus.footer.acceptedPaymentsSentence, kind: 'text' },
    { path: 'footer.regionLine', text: menus.footer.regionLine, kind: 'text' },
  ]
}
