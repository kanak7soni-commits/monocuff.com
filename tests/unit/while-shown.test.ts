import { describe, expect, it } from 'vitest'
import { checkValue } from '@/lib/site/checks'
import type { CollectionsDocument, HomeDocument, HomeItemsSection, HomeSection, HomeWordsSection } from '@/lib/site/content'
import type { CopyField } from '@/lib/site/copy-checks'
import { documentDefinition, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import { editorShape } from '@/lib/site/drafts'
import { startingFacts } from '@/lib/site/facts'
import { homeSections, newSection, type BuiltInSection } from '@/lib/site/home'
import type { AnnouncementSettings, MenusSettings } from '@/lib/site/settings'
import { startingDocument } from '@/server/site/starting-content'

/*
 * "What is hidden is checked once it is shown again, so it never stops the rest from being saved"
 * (STITCHFORD.md §13.1; src/lib/site/while-shown.ts), for everything the office can hide: each part
 * unfinished in every way its editor allows, hidden and then shown.
 */

const LONG = 'Shirts for every day of the week. '.repeat(20).trim()

function problemsOf<K extends DocumentKey>(key: K, value: DocumentValue<K>): string[] {
  const { schema, copy, facts } = documentDefinition(key)
  const verdict = checkValue(schema, value, { copy: copy as (value: unknown) => CopyField[], factsAllowed: facts, context: { facts: startingFacts } })
  return verdict.ok ? [] : Object.keys(verdict.problems)
}

const home = startingDocument('home.men')
const menus = startingDocument('settings.menus')
const announcement = startingDocument('settings.announcement')
const collections = startingDocument('collections')

const added = (section: HomeSection) => (shown: boolean): HomeDocument => ({ ...home, sections: [...homeSections(home.sections), { ...section, shown }] })
const own = (type: BuiltInSection, change: Partial<HomeDocument>) => (shown: boolean): HomeDocument => ({
  ...home,
  ...change,
  sections: homeSections(home.sections).map((section) => (section.type === type ? { ...section, shown } : section)),
})
const words: HomeWordsSection = { ...(newSection('words') as HomeWordsSection), photo: { src: '', alt: '' }, primary: { label: 'Shop now', href: '' } }
const items = newSection('items') as HomeItemsSection

const HOME: [string, (shown: boolean) => HomeDocument, string[]][] = [
  ['an added section not written yet', added(words), ['sections.5.heading', 'sections.5.primary.href', 'sections.5.photo.src', 'sections.5.photo.alt']],
  ['an added section with a detail that does not exist', added({ ...words, heading: '{{nonsense}}', photo: undefined, primary: undefined }), ['sections.5.heading']],
  ['a row of products without its products', added(items), ['sections.5.heading', 'sections.5.products']],
  ['a row of products without its category', added({ ...items, heading: 'New linen', from: 'category' }), ['sections.5.category']],
  ['Why choose us', own('making', { making: { title: '', facts: [{ title: 'Made in India {{', text: LONG }], beside: 'photo' } }), ['making.title', 'making.facts.0.text', 'making.photo.src']],
  ['Services', own('services', { services: { title: LONG, rows: [{ name: '', text: '', href: undefined }], assistance: { shown: false, text: '', whatsappLink: '' } } }), ['services.title', 'services.rows.0.name', 'services.rows.0.text']],
  ['the photograph beside Shop by category', own('categories', { categoryFeature: { slug: '', show: 'photo', caption: undefined }, words: { categories: LONG } as HomeDocument['words'] }), ['categoryFeature.photo.src', 'words.categories']],
  ['a heading of the journal section', own('journal', { words: { journal: '{{nonsense}}' } as HomeDocument['words'] }), ['words.journal']],
  ['New in', (shown) => ({ ...home, newIn: { shown }, words: { newIn: LONG } as HomeDocument['words'] }), ['words.newIn']],
  ['size assistance', (shown) => ({ ...home, services: { ...home.services!, assistance: { shown, text: LONG, whatsappLink: 'Chat {{' } }, words: { assistance: LONG } as HomeDocument['words'] }), ['services.assistance.text', 'words.assistance']],
  // The link to Shop the look shows while two products or more are chosen for it (src/server/site/home.ts).
  ['the link text of Shop the look', (shown) => ({ ...home, look: shown ? ['the-oxford-shirt', 'the-linen-shirt'] : ['the-oxford-shirt'], words: { look: LONG } as HomeDocument['words'] }), ['words.look']],
]

const UNWRITTEN = { label: '', href: '' }
const MENUS: [string, (shown: boolean) => MenusSettings, string[]][] = [
  ['a link of the menu', (shown) => ({ ...menus, nav: { ...menus.nav, men: [{ ...UNWRITTEN, show: shown ? 'all' : 'hidden' }, ...menus.nav.men] } }), ['nav.men.0.label', 'nav.men.0.href']],
  ['a link of the phone menu', (shown) => ({ ...menus, menuLinks: [{ label: LONG, href: 'help/ret', show: shown ? 'all' : 'hidden' }] }), ['menuLinks.0.label', 'menuLinks.0.href']],
  ['a link of the footer', (shown) => ({ ...menus, footer: { ...menus.footer, columns: [{ title: 'Shop', links: [{ label: '{{nonsense}}', href: '/', show: shown ? 'phones' : 'hidden' }] }] } }), ['footer.columns.0.links.0.label']],
  [
    'the panel of a link that computers do not show',
    (shown) => ({ ...menus, nav: { ...menus.nav, men: [{ label: 'Linen', href: '/men/linen-shirts', show: shown ? 'all' : 'phones', panel: { kind: 'photo', photo: { src: '', alt: '' }, text: '', link: UNWRITTEN } }] } }),
    ['nav.men.0.panel.photo.src', 'nav.men.0.panel.photo.alt', 'nav.men.0.panel.text', 'nav.men.0.panel.link.label', 'nav.men.0.panel.link.href'],
  ],
  ['the newsletter', (on) => ({ ...menus, footer: { ...menus.footer, newsletter: { on, title: LONG, text: '{{nonsense}}' } } }), ['footer.newsletter.title']],
]

const ANNOUNCEMENT: [string, (on: boolean) => AnnouncementSettings, string[]][] = [
  ['the usual announcement', (on) => ({ ...announcement, on, text: LONG, shortText: '{{nonsense}}', link: { label: LONG, href: '' } }), ['text', 'link.label']],
  ['the announcement for certain days', (on) => ({ ...announcement, days: { on, text: LONG, shortText: 'Closed {{', link: { label: '', href: '' }, from: null, until: null } }), ['days.text']],
]

const row = collections.lookRows[0]!
const COLLECTIONS: [string, (shown: boolean) => CollectionsDocument, string[]][] = [
  ['Shop the look', (shown) => ({ ...collections, lookRows: [{ ...row, shown, title: '', caption: LONG, productSlugs: [], image: { src: '', alt: '' } }] }), ['lookRows.0.title', 'lookRows.0.caption', 'lookRows.0.productSlugs', 'lookRows.0.image.src', 'lookRows.0.image.alt']],
]

describe('what is hidden', () => {
  it.each(HOME)('on the home page, %s, waits until it is shown again', (_, page, fields) => {
    expect(problemsOf('home.men', page(false))).toEqual([])
    expect(problemsOf('home.men', page(true)).sort()).toEqual([...fields].sort())
  })

  it.each(MENUS)('in the menus, %s, waits until it is shown again', (_, value, fields) => {
    expect(problemsOf('settings.menus', value(false))).toEqual([])
    expect(problemsOf('settings.menus', value(true)).sort()).toEqual([...fields].sort())
  })

  it.each(ANNOUNCEMENT)('%s, waits until it is shown again', (_, value, fields) => {
    expect(problemsOf('settings.announcement', value(false))).toEqual([])
    expect(problemsOf('settings.announcement', value(true))).toEqual(expect.arrayContaining(fields))
  })

  it.each(COLLECTIONS)('on a collection’s page, %s, waits until it is shown again', (_, value, fields) => {
    expect(problemsOf('collections', value(false))).toEqual([])
    expect(problemsOf('collections', value(true)).sort()).toEqual([...fields].sort())
  })

  it('of a section of the shop, the journal and the fabrics, are its own words, never the kinds a story may still have', () => {
    const journal = { ...startingDocument('journal.index'), title: '', intro: LONG, description: '{{nonsense}}' }
    expect(problemsOf('journal.index', { ...journal, shown: false })).toEqual([])
    expect(problemsOf('journal.index', { ...journal, shown: true }).sort()).toEqual(['description', 'intro', 'title'])
    expect(problemsOf('journal.index', { ...journal, shown: false, kinds: [] })).toEqual(['kinds'])
    const fabrics = { ...startingDocument('fabrics.index'), title: '', closing: LONG }
    expect(problemsOf('fabrics.index', { ...fabrics, shown: false })).toEqual([])
    expect(problemsOf('fabrics.index', { ...fabrics, shown: true }).sort()).toEqual(['closing', 'title'])
  })

  it('is kept as it was written', () => {
    const page = added({ ...words, heading: '  ', text: LONG })(false)
    expect(documentDefinition('home.men').schema.parse(page).sections?.[5]).toEqual(page.sections![5])
    const { making } = own('making', { making: { title: '', facts: [] } })(false)
    expect(documentDefinition('home.men').schema.parse({ ...home, making, sections: [{ type: 'making', shown: false }] }).making).toEqual(making)
  })

  it('is only what has a switch: a courier that is off keeps its checks', () => {
    const delivery = startingDocument('settings.delivery')
    const couriers = delivery.couriers.map((courier) => ({ ...courier, on: false, name: 'Courier {{name}}' }))
    expect(problemsOf('settings.delivery', { ...delivery, couriers: [...delivery.couriers, ...couriers.slice(0, 1)] })).toEqual([`couriers.${delivery.couriers.length}.name`])
  })

  it('may be left out of a document, as before it could be hidden', () => {
    const { schema } = documentDefinition('settings.announcement')
    expect(schema.parse({ on: false })).toEqual({ on: false, text: '', shortText: '', link: { label: '', href: '' }, checkout: false, days: { on: false, text: '', shortText: '', link: { label: '', href: '' }, from: null, until: null } })
    expect(schema.safeParse({ on: true }).error?.issues.map((issue) => issue.path.join('.'))).toEqual(['text'])
  })

  it('holds no address of a kind the shop never links to, and nothing its editor could not have written', () => {
    const unsafe = added({ ...words, primary: { label: 'Shop now', href: 'javascript:alert(1)' } })(false)
    expect(problemsOf('home.men', unsafe)).toContain('sections.5.primary.href')
    const other = added({ ...words, heading: 5 as unknown as string })(false)
    expect(problemsOf('home.men', other)).toContain('sections.5.heading')
    expect(editorShape(documentDefinition('home.men').schema, other)).toBe(false)
    expect(editorShape(documentDefinition('home.men').schema, added({ type: 'video' } as unknown as HomeSection)(false))).toBe(false)
  })
})
