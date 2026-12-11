/**
 * Which words of each document are which, for the copy checks (./copy-checks.ts): the paths of the
 * form fields, the face each is set in (amounts never go in the house face), and where links may go. One
 * function per kind of document; `copyFieldsFor(key, value)` picks it for a document key.
 */

import type { Block, OneSideWording } from '@/content/types'
import type { CollectionsDocument, HomeBandsDocument, HomeDocument, JournalIndexDocument, PageDocument, StoryDocument } from './content'
import type { CopyFace, CopyField } from './copy-checks'
import type { AnnouncementSettings, MenusSettings } from './settings'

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

function figureFields(figure: Figure, path: string, face: CopyFace): CopyField[] {
  return [
    ...photoFields(figure, path),
    ...(figure.title ? [{ path: `${path}.title`, text: figure.title, kind: 'text' as const, face: 'serif' as const }] : []),
    ...oneSideFields(figure.titleOneSide, `${path}.titleOneSide`, { kind: 'text', face: 'serif' }),
    ...(figure.caption ? [{ path: `${path}.caption`, text: figure.caption, kind: 'text' as const, face }] : []),
    ...oneSideFields(figure.captionOneSide, `${path}.captionOneSide`, { kind: 'text', face }),
  ]
}

/**
 * A page's or story's sections. On written pages, paragraphs, lists, tables, notes, terms and
 * answers are set in the shop face and may carry amounts; in a story all text is the house face.
 * Headings and quotations are the serif everywhere.
 */
export function blockFields(blocks: readonly Block[], prefix: string, body: CopyFace): CopyField[] {
  return blocks.flatMap((block, index): CopyField[] => {
    const at = `${prefix}.${index}`
    switch (block.type) {
      case 'p':
      case 'note':
        return [{ path: `${at}.text`, text: block.text, kind: 'text', face: body, links: true }, ...oneSideFields(block.oneSide, `${at}.oneSide`, { kind: 'text', face: body, links: true })]
      case 'h2':
      case 'h3':
        return [{ path: `${at}.text`, text: block.text, kind: 'text', face: 'serif' }, ...oneSideFields(block.oneSide, `${at}.oneSide`, { kind: 'text', face: 'serif' })]
      case 'list':
        // A plain point is checked at items.<i>; a point with a condition or one-side wording at items.<i>.text.
        return block.items.flatMap((item, i): CopyField[] =>
          typeof item === 'string'
            ? [{ path: `${at}.items.${i}`, text: item, kind: 'text', face: body, links: true }]
            : [
                { path: `${at}.items.${i}.text`, text: item.text, kind: 'text', face: body, links: true },
                ...oneSideFields(item.oneSide, `${at}.items.${i}.oneSide`, { kind: 'text', face: body, links: true }),
              ],
        )
      case 'table':
        return [
          { path: `${at}.caption`, text: block.caption, kind: 'text', face: 'shop' },
          ...block.head.map((cell, i): CopyField => ({ path: `${at}.head.${i}`, text: cell, kind: 'text', face: 'shop' })),
          // A plain row's cells are at rows.<r>.<c>; a row with a condition's at rows.<r>.cells.<c>.
          ...block.rows.flatMap((row, r) =>
            (Array.isArray(row) ? row : row.cells).map((cell, c): CopyField => ({ path: Array.isArray(row) ? `${at}.rows.${r}.${c}` : `${at}.rows.${r}.cells.${c}`, text: cell, kind: 'text', face: 'shop', links: true })),
          ),
        ]
      case 'dl':
        return block.items.flatMap((item, i): CopyField[] => [
          { path: `${at}.items.${i}.term`, text: item.term, kind: 'text', face: 'shop' },
          { path: `${at}.items.${i}.text`, text: item.text, kind: 'text', face: body, links: true },
        ])
      case 'faq':
        return block.items.flatMap((item, i): CopyField[] => [
          { path: `${at}.items.${i}.question`, text: item.question, kind: 'text', face: 'shop' },
          { path: `${at}.items.${i}.answer`, text: item.answer, kind: 'text', face: body, links: true },
        ])
      case 'image':
        return figureFields(block, at, 'shop')
      case 'gallery':
        return block.images.flatMap((figure, i) => figureFields(figure, `${at}.images.${i}`, 'shop'))
      case 'quote':
        return [
          { path: `${at}.text`, text: block.text, kind: 'text', face: 'serif' },
          ...oneSideFields(block.oneSide, `${at}.oneSide`, { kind: 'text', face: 'serif' }),
          ...(block.cite ? [{ path: `${at}.cite`, text: block.cite, kind: 'text' as const, face: 'shop' as const }] : []),
        ]
      case 'product':
        return [{ path: `${at}.slug`, text: block.slug, kind: 'product' }]
      case 'sizeChart':
        return []
    }
  })
}

export function pageFields(page: PageDocument): CopyField[] {
  return [
    { path: 'title', text: page.title, kind: 'text', face: 'serif' },
    { path: 'description', text: page.description, kind: 'meta' },
    ...oneSideFields(page.descriptionOneSide, 'descriptionOneSide', { kind: 'meta' }),
    ...(page.intro ? [{ path: 'intro', text: page.intro, kind: 'text' as const, face: 'shop' as const, links: true }] : []),
    ...oneSideFields(page.introOneSide, 'introOneSide', { kind: 'text', face: 'shop', links: true }),
    ...(page.actions ?? []).flatMap((action, i): CopyField[] => [
      { path: `actions.${i}.label`, text: action.label, kind: 'text', face: 'shop' },
      { path: `actions.${i}.href`, text: action.href, kind: 'href' },
    ]),
    ...blockFields(page.blocks, 'blocks', 'shop'),
  ]
}

/** Journal text is set in the house face throughout, so no amounts anywhere in a story. */
export function storyFields(story: StoryDocument): CopyField[] {
  return [
    { path: 'title', text: story.title, kind: 'text', face: 'serif' },
    { path: 'description', text: story.description, kind: 'meta' },
    { path: 'standfirst', text: story.standfirst, kind: 'text', face: 'serif' },
    ...figureFields(story.hero, 'hero', 'serif'),
    ...(story.teaser ? figureFields(story.teaser, 'teaser', 'serif') : []),
    ...blockFields(story.blocks, 'blocks', 'serif'),
    ...story.productSlugs.map((slug, i): CopyField => ({ path: `productSlugs.${i}`, text: slug, kind: 'product' })),
    // "Read next" must be a story on the journal.
    { path: 'readNext', text: `/journal/${story.readNext}`, kind: 'href' },
  ]
}

export function journalIndexFields(index: JournalIndexDocument): CopyField[] {
  return [
    { path: 'title', text: index.title, kind: 'text', face: 'serif' },
    { path: 'description', text: index.description, kind: 'meta' },
    { path: 'intro', text: index.intro, kind: 'text', face: 'serif' },
  ]
}

const linkFields = (link: { label: string; href: string }, path: string): CopyField[] => [
  { path: `${path}.label`, text: link.label, kind: 'text', face: 'shop' },
  { path: `${path}.href`, text: link.href, kind: 'href' },
]

export function homeFields(home: HomeDocument): CopyField[] {
  const oneSideLinks = (['women', 'men'] as const).flatMap((side) => (home.secondaryOneSide?.[side] ? linkFields(home.secondaryOneSide[side]!, `secondaryOneSide.${side}`) : []))
  return [
    ...(home.title ? [{ path: 'title', text: home.title, kind: 'text' as const, face: 'shop' as const }] : []),
    { path: 'description', text: home.description, kind: 'meta' },
    ...photoFields(home.hero, 'hero'),
    ...photoFields(home.phoneHero, 'phoneHero'),
    { path: 'heroTitle', text: home.heroTitle, kind: 'text', face: 'serif' },
    { path: 'headline.text', text: home.headline.text, kind: 'text', face: 'serif' },
    { path: 'intro', text: home.intro, kind: 'text', face: 'serif' },
    ...oneSideFields(home.introOneSide, 'introOneSide', { kind: 'text', face: 'serif' }),
    ...linkFields(home.primary, 'primary'),
    ...linkFields(home.secondary, 'secondary'),
    ...oneSideLinks,
    ...home.look.map((slug, i): CopyField => ({ path: `look.${i}`, text: slug, kind: 'product' })),
    { path: 'categoryFeature.slug', text: home.categoryFeature.slug, kind: 'product' },
    ...home.gifts.map((slug, i): CopyField => ({ path: `gifts.${i}`, text: slug, kind: 'product' })),
    // The journal band's stories must be on the journal.
    ...home.journal.map((slug, i): CopyField => ({ path: `journal.${i}`, text: slug, kind: 'story' })),
  ]
}

export function homeBandsFields(bands: HomeBandsDocument): CopyField[] {
  return [
    { path: 'gifting.title', text: bands.gifting.title, kind: 'text', face: 'serif' },
    ...(bands.gifting.line ? [{ path: 'gifting.line', text: bands.gifting.line, kind: 'text' as const, face: 'shop' as const }] : []),
    { path: 'gifting.categoryLabel', text: bands.gifting.categoryLabel, kind: 'text', face: 'serif' },
    { path: 'gifting.note', text: bands.gifting.note, kind: 'text', face: 'shop' },
    ...photoFields(bands.atelier.image, 'atelier.image'),
    { path: 'atelier.caption', text: bands.atelier.caption, kind: 'text', face: 'shop' },
    { path: 'atelier.title', text: bands.atelier.title, kind: 'text', face: 'serif' },
    { path: 'atelier.intro', text: bands.atelier.intro, kind: 'text', face: 'shop' },
    ...bands.atelier.details.flatMap((detail, i): CopyField[] => [
      { path: `atelier.details.${i}.term`, text: detail.term, kind: 'text', face: 'serif' },
      { path: `atelier.details.${i}.text`, text: detail.text, kind: 'text', face: 'shop' },
    ]),
    { path: 'atelier.services', text: bands.atelier.services, kind: 'text', face: 'shop', links: true },
    ...(bands.services ? servicesBandFields(bands.services) : []),
  ]
}

/** Our services: the title and the sentence (from 768 px) are in the house face. */
function servicesBandFields(band: NonNullable<HomeBandsDocument['services']>): CopyField[] {
  return [
    { path: 'services.title', text: band.title, kind: 'text', face: 'serif' },
    { path: 'services.sentence', text: band.sentence, kind: 'text', face: 'serif' },
    { path: 'services.fittingLink', text: band.fittingLink, kind: 'text', face: 'shop' },
    { path: 'services.whatsappLink', text: band.whatsappLink, kind: 'text', face: 'shop' },
    ...(['delivery', 'alterations', 'repairs'] as const).flatMap((row): CopyField[] => [
      { path: `services.${row}.name`, text: band[row].name, kind: 'text', face: 'shop' },
      { path: `services.${row}.text`, text: band[row].text, kind: 'text', face: 'shop' },
    ]),
  ]
}

export function collectionsFields(collections: CollectionsDocument): CopyField[] {
  const empty = collections.empty
  const sentence = (value: { before: string; after: string }, path: string): CopyField[] => [
    { path: `${path}.before`, text: value.before, kind: 'text', face: 'shop' },
    { path: `${path}.after`, text: value.after, kind: 'text', face: 'shop' },
  ]
  return [
    ...Object.entries(collections.introductions).map(([key, text]): CopyField => ({ path: `introductions.${key}`, text, kind: 'text', face: 'shop', links: true })),
    ...collections.lookRows.flatMap((row, i): CopyField[] => [
      { path: `lookRows.${i}.eyebrow`, text: row.eyebrow, kind: 'text', face: 'shop' },
      { path: `lookRows.${i}.title`, text: row.title, kind: 'text', face: 'serif' },
      { path: `lookRows.${i}.caption`, text: row.caption, kind: 'text', face: 'shop' },
      ...photoFields(row.image, `lookRows.${i}.image`),
      ...row.productSlugs.map((slug, p): CopyField => ({ path: `lookRows.${i}.productSlugs.${p}`, text: slug, kind: 'product' })),
    ]),
    { path: 'fittingsTile.eyebrow', text: collections.fittingsTile.eyebrow, kind: 'text', face: 'shop' },
    { path: 'fittingsTile.title', text: collections.fittingsTile.title, kind: 'text', face: 'serif' },
    { path: 'fittingsTile.text', text: collections.fittingsTile.text, kind: 'text', face: 'shop' },
    ...linkFields(collections.fittingsTile.link, 'fittingsTile.link'),
    ...photoFields(collections.fittingsTile.image, 'fittingsTile.image'),
    ...(empty
      ? [
          { path: 'empty.title', text: empty.title, kind: 'text' as const, face: 'serif' as const },
          ...sentence(empty.category.women, 'empty.category.women'),
          ...sentence(empty.category.men, 'empty.category.men'),
          ...sentence(empty.categoryOneSide.women, 'empty.categoryOneSide.women'),
          ...sentence(empty.categoryOneSide.men, 'empty.categoryOneSide.men'),
          { path: 'empty.newIn', text: empty.newIn, kind: 'text' as const, face: 'shop' as const },
          { path: 'empty.saleTitle', text: empty.saleTitle, kind: 'text' as const, face: 'serif' as const },
          { path: 'empty.sale', text: empty.sale, kind: 'text' as const, face: 'shop' as const },
        ]
      : []),
  ]
}

export function announcementFields(announcement: AnnouncementSettings): CopyField[] {
  return [
    { path: 'text', text: announcement.text, kind: 'text', face: 'shop' },
    { path: 'shortText', text: announcement.shortText, kind: 'text', face: 'shop' },
    ...linkFields(announcement.link, 'link'),
  ]
}

export function menusFields(menus: MenusSettings): CopyField[] {
  const list = (items: readonly { label: string; href: string }[], path: string) => items.flatMap((item, i) => linkFields(item, `${path}.${i}`))
  return [
    ...list(menus.nav.women, 'nav.women'),
    ...list(menus.nav.men, 'nav.men'),
    ...list(menus.services, 'services'),
    ...list(menus.menuLinks, 'menuLinks'),
    ...menus.popularSearches.map((search, i): CopyField => ({ path: `popularSearches.${i}.label`, text: search.label, kind: 'text', face: 'shop' })),
    { path: 'footer.newsletter.title', text: menus.footer.newsletter.title, kind: 'text', face: 'serif' },
    { path: 'footer.newsletter.text', text: menus.footer.newsletter.text, kind: 'text', face: 'shop' },
    ...menus.footer.columns.flatMap((column, c): CopyField[] => [
      { path: `footer.columns.${c}.title`, text: column.title, kind: 'text', face: 'shop' },
      ...list(column.links, `footer.columns.${c}.links`),
    ]),
    { path: 'footer.acceptedPaymentsSentence', text: menus.footer.acceptedPaymentsSentence, kind: 'text', face: 'shop' },
    { path: 'footer.regionLine', text: menus.footer.regionLine, kind: 'text', face: 'shop' },
  ]
}
