/**
 * The site's content foundation (CONTENT.md): the schemas accept the starting content, the starting
 * content stored with facts is exactly today's content once its facts are filled in, facts resolve
 * and follow the settings, the copy checks, the contrast check, the version lines and the
 * photograph resolver.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contentPages, journalIndex, journalStories } from '@/content'
import { campaigns, MAKING_BAND, services } from '@/content/campaign'
import { collectionIntroduction, collectionWordsWith, LOOK_ROWS } from '@/content/collections'
import type { CollectionKind } from '@/lib/listing'
import { sizeCharts } from '@/content/size-charts'
import { readingMinutes } from '@/content/text'
import { builtInImageSize, editorialImage, staticImage } from '@/lib/images'
import { checkValue, factProblems, stringsIn } from '@/lib/site/checks'
import { pageDocumentSchema, storyDocumentSchema, toContentPage, toJournalStory } from '@/lib/site/content'
import { contrastFailures, contrastMessage, roleColours } from '@/lib/site/contrast'
import { checkCopy, missingIn, problemsByField, type CopyField } from '@/lib/site/copy-checks'
import { blockFields, pageFields, storyFields } from '@/lib/site/copy-fields'
import { DOCUMENT_KEYS, DOCUMENTS, documentDefinition } from '@/lib/site/documents'
import { FACTS, factValues, resolveFacts, startingFacts, tokenFacts, unknownFacts, withFacts, strayBraces, factOptions } from '@/lib/site/facts'
import { errorsAfterReorder, errorsUnder, getIn, insertItem, moveItem, removeItem, rowsMoved, setIn } from '@/lib/site/edit'
import { hrefSchema, hrefShapeAllowed, isPhotoAddress } from '@/lib/site/fields'
import { linkKind } from '@/lib/site/link-kind'
import { builtInPhotos, photographCreditLine } from '@/lib/site/media'
import { addressProblem, choiceName, choicesMatching, isKnownSitePath, missingChoice, pagePath, siteIndexOf, waitingAt, type LinkChoice } from '@/lib/site/links'
import { announcementSettingsSchema, SETTINGS_GROUPS, SETTINGS_SCHEMAS, whatsappHref, type SiteSettings } from '@/lib/site/settings'
import { sizeChartsSchema, sizeChartTable } from '@/lib/site/size-charts'
import { startingSettings } from '@/lib/site/starting-settings'
import { changedLine, conflictMessage, draftLine, historyRows, whenPhrase } from '@/lib/site/versions'
import { appearanceFromTokens, startingDocument, startingDocuments, startingPages, startingSiteSettings, startingStories } from '@/server/site/starting-content'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'
import { store } from '@/theme/store'

const tokens = readFileSync(join(__dirname, '..', '..', 'src', 'theme', 'tokens.css'), 'utf8')
const copy = <T>(value: T): T => structuredClone(value)
const ctx = { facts: startingFacts }

/* ───────────────────────── Schemas ───────────────────────── */

/** Pages a link can open, by address. */
const choices = (...hrefs: string[]): LinkChoice[] => hrefs.map((href) => ({ href, name: href, group: 'Pages' }))

describe('the schemas', () => {
  it('accept every starting document as stored, with its facts', () => {
    for (const { key, value } of startingDocuments()) {
      const parsed = documentDefinition(key).schema.safeParse(value)
      expect(parsed.success, `${key}: ${parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 2))}`).toBe(true)
    }
  })

  it('accept every settings group, the appearance as tokens.css sets it, and the size charts', () => {
    for (const group of SETTINGS_GROUPS) expect(SETTINGS_SCHEMAS[group].safeParse(startingSettings[group]).success, group).toBe(true)
    const appearance = appearanceFromTokens(tokens)
    expect(SETTINGS_SCHEMAS.appearance.parse(appearance).colours.ink).toBe('#121816')
    expect(appearance.wordmarkTracking).toBeGreaterThan(0)
    expect(sizeChartsSchema.safeParse(sizeCharts).success).toBe(true)
  })

  it('accept every written page and journal story as stored', () => {
    for (const page of startingPages()) {
      const parsed = pageDocumentSchema.safeParse(page.document)
      expect(parsed.success, `${page.href}: ${parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 2))}`).toBe(true)
    }
    for (const story of startingStories()) {
      const parsed = storyDocumentSchema.safeParse(story.document)
      expect(parsed.success, `${story.slug}: ${parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 2))}`).toBe(true)
    }
  })

  it('give every document a label, what it changes on the shop and where to see it', () => {
    for (const key of DOCUMENT_KEYS) {
      const d = DOCUMENTS[key]
      expect(d.label.length).toBeGreaterThan(3)
      expect(d.changes).toMatch(/\.$/)
      expect(d.shopHref).toMatch(/^\//)
      // The shop side is fixed (the shop sells men's clothing only): no office screen changes it, so it
      // points at the overview; every other document has a screen of its own.
      expect(d.officeHref).toMatch(key === 'settings.sides' ? /^\/admin$/ : /^\/admin\//)
    }
  })

  it('refuse what does not fit the shop, in plain words', () => {
    const bad = announcementSettingsSchema.safeParse({ on: true, text: 'x'.repeat(200), shortText: 'Short', link: { label: '', href: 'javascript:alert(1)' } })
    expect(bad.success).toBe(false)
    const messages = bad.success ? [] : bad.error.issues.map((i) => i.message)
    expect(messages).toContain('Keep the full text to 140 characters.')
    expect(messages.some((m) => /address in the shop/.test(m))).toBe(true)
    expect(messages.join(' ')).not.toMatch(/string|undefined|regex|schema/i)
  })

  it('never let a fact make a link to anything but a site page, https, tel or mailto', () => {
    for (const href of ['{{whatsappHref}}', '{{phoneHref}}', '/help/{{season}}', 'https://wa.me/{{phone}}', 'mailto:{{email}}', '/help/returns#refunds']) {
      expect(hrefShapeAllowed(href), href).toBe(true)
    }
    expect(announcementSettingsSchema.safeParse({ ...startingSettings.announcement, link: { label: 'Ask about your size', href: '{{whatsappHref}}' } }).success).toBe(true)
    for (const href of ['javascript:alert(1)//{{name}}', 'JavaScript:{{name}}', 'data:text/html,{{name}}', '//other.example/{{name}}', 'http://{{name}}.example', ' javascript:{{name}}', '/\\other.example/{{name}}']) {
      expect(hrefShapeAllowed(href), href).toBe(false)
      expect(announcementSettingsSchema.safeParse({ ...startingSettings.announcement, link: { label: 'Ask about your size', href } }).success, href).toBe(false)
    }
  })

  it('never take a backslash for a site address: browsers open "/\\\\other.example" as another site', () => {
    for (const href of ['/\\other.example', '/\\\\other.example', '/help\\..\\x']) {
      expect(linkKind(href), href).toBeNull()
      expect(hrefShapeAllowed(href), href).toBe(false)
      expect(addressProblem(href, choices('/help/returns')), href).not.toBeNull()
    }
    expect(linkKind('/help/returns#refunds')).toBe('site')
  })

  it('take photographs only from the shop’s own files and the library’s storage, which the shop can show', () => {
    for (const src of ['/images/editorial/linen-shirts-on-wooden-hangers.jpg', '/uploads/site/2026/0b0f2c1e.jpg', 'https://abc123.public.blob.vercel-storage.com/site/2026/0b0f.jpg']) {
      expect(isPhotoAddress(src), src).toBe(true)
    }
    for (const src of ['https://other.example/photo.jpg', 'http://abc.public.blob.vercel-storage.com/x.jpg', '//other.example/x.jpg', '/uploads/../.env', '/images\\x.jpg', 'javascript:alert(1)']) {
      expect(isPhotoAddress(src), src).toBe(false)
    }
    // The library offers photographs and the shop's own drawings (the size guide's shirt with the
    // tape), so a picture changed for a photograph can be changed back; never a product's technical
    // drawing or the drawing shown for a product without a photograph.
    const library = builtInPhotos()
    expect(library.some((p) => p.src.startsWith('/images/products/') && (p.src.endsWith('.svg') || p.src.includes('/placeholders/')))).toBe(false)
    expect(library.some((p) => p.src === '/images/products/the-oxford-shirt/flat.svg')).toBe(false)
    expect(library.find((p) => p.src === '/images/drawings/measuring-a-shirt.svg')).toMatchObject({ name: 'Measuring a shirt' })
    // A photograph starts from the description images.json keeps with it.
    expect(library.find((p) => p.src === '/images/editorial/folded-shirts-on-shelves.jpg')?.alt).toMatch(/^Folded shirts stacked on wooden shelves/)
    expect(library.some((p) => p.src === '/images/editorial/linen-shirts-on-wooden-hangers.jpg')).toBe(true)
  })

  it('offer only the house typefaces the shop can load', () => {
    expect(SETTINGS_SCHEMAS.appearance.safeParse({ ...startingSettings.appearance, houseFace: 'castoro' }).success).toBe(true)
    expect(SETTINGS_SCHEMAS.appearance.safeParse({ ...startingSettings.appearance, houseFace: 'Comic Sans; color: red' }).success).toBe(false)
  })
})

/* ───────────────────────── The starting content ───────────────────────── */

describe('the starting content, stored with facts', () => {
  it('is today’s content once its facts are filled in, for every page', () => {
    const stored = startingPages()
    expect(stored.map((p) => p.href)).toEqual(contentPages.map((p) => p.href))
    for (const row of stored) {
      const resolved = toContentPage(row, resolveFacts(row.document, startingFacts))
      expect(resolved, row.href).toStrictEqual(contentPages.find((p) => p.href === row.href))
    }
  })

  it('is today’s journal once its facts are filled in, reading times included', () => {
    const stored = startingStories()
    expect(stored.map((s) => s.slug)).toEqual(journalStories.map((s) => s.slug))
    for (const row of stored) {
      const document = resolveFacts(row.document, startingFacts)
      const today = journalStories.find((s) => s.slug === row.slug)!
      expect(toJournalStory(row.slug, document, readingMinutes(document.blocks)), row.slug).toStrictEqual(today)
    }
    expect(resolveFacts(startingDocument('journal.index'), startingFacts)).toStrictEqual(journalIndex)
  })

  it('is today’s home pages, bands and collection words once their facts are filled in', () => {
    for (const side of ['women', 'men'] as const) {
      const { journal, making, services: rows, ...home } = resolveFacts(startingDocument(`home.${side}`), startingFacts)
      expect(journal).toEqual([])
      expect(home).toStrictEqual(campaigns[side])
      // Why choose us and Services: the gifting band and the atelier band are gone (STITCHFORD.md §8).
      expect({ making, services: rows }).toStrictEqual({ making: MAKING_BAND, services })
    }
    expect(resolveFacts(startingDocument('collections'), startingFacts)).toStrictEqual(collectionWordsWith(startingFacts))
  })

  it('is exactly what the collection pages show today: introductions and look rows, with no fittings tile', () => {
    const words = resolveFacts(startingDocument('collections'), startingFacts)
    expect(words.lookRows).toStrictEqual(LOOK_ROWS)
    expect(words).not.toHaveProperty('fittingsTile')
    expect(words).not.toHaveProperty('fittingsTileHiddenIn')
    for (const side of ['women', 'men'] as const) {
      const keys: [CollectionKind, string][] = [['new-in', 'new-in'], ['sale', 'sale'], ...CATEGORIES.filter((c) => c.side === side).map((c): [CollectionKind, string] => ['category', c.slug])]
      for (const [kind, slug] of keys) {
        const key = `${side}/${kind === 'category' ? slug : kind}`
        expect(words.introductions[key] ?? 'DESCRIPTION', key).toBe(collectionIntroduction(side, slug, 'DESCRIPTION'))
      }
    }
  })

  it('is today’s settings once the menus’ facts are filled in', () => {
    const settings = startingSiteSettings()
    expect(resolveFacts(settings.menus, factValues(settings))).toStrictEqual(copy(startingSettings.menus))
    const noDays = { on: false, text: '', shortText: '', link: { label: '', href: '' }, from: null, until: null }
    expect(settings.announcement).toStrictEqual({ on: true, ...copy(store.announcement), checkout: false, days: noDays })
    // The shop sells men only (STITCHFORD.md §3).
    expect(settings.sides).toStrictEqual({ women: false, men: true })
    // Every other group is store.ts's values (and the promises of src/content/facts.ts), unchanged.
    expect(settings.store).toStrictEqual({
      name: store.name,
      wordmark: store.wordmark,
      description: store.description,
      titleLine: store.titleLine,
      oneSide: { description: { ...store.oneSide.description }, titleLine: { ...store.oneSide.titleLine } },
      season: store.season,
      officeName: store.office.name,
      // No logo, icon or shared picture of its own: the drawn ones.
      logo: null,
      logoDark: null,
      icon: null,
      sharePicture: null,
      verification: { google: '', meta: '' },
    })
    expect(settings.contact.gstin).toBe(store.gstin)
    expect(settings.contact.clientServices).toStrictEqual({ phone: store.clientServices.phone, email: store.clientServices.email, hours: store.clientServices.hours })
    // No atelier (STITCHFORD.md §8): its name and addresses are not kept.
    expect(settings.contact).not.toHaveProperty('atelier')
    expect(settings.contact.grievanceOfficer).toStrictEqual({ ...store.grievanceOfficer })
    for (const [name, value] of Object.entries(store.policies)) expect((settings.policies as Record<string, unknown>)[name], name).toStrictEqual(Array.isArray(value) ? [...value] : value)
    expect(settings.delivery.standardDays).toStrictEqual({ ...store.delivery.standardDays })
    expect(settings.delivery.expressPrefixes).toStrictEqual([...store.delivery.expressPrefixes])
    expect(settings.delivery.remotePrefixes).toStrictEqual([...store.delivery.remotePrefixes])
    expect(startingDocument('size-charts')).toStrictEqual(sizeCharts)
  })

  it('stores facts rather than their values, so a policy changed in the office changes the words', () => {
    const returns = startingPages().find((p) => p.href === '/help/returns')!
    expect(JSON.stringify(returns.document)).toContain('{{returnDays}}')
    expect(JSON.stringify(returns.document)).not.toMatch(/within 30 days/)
    const changed: SiteSettings = { ...copy(startingSettings), policies: { ...copy(startingSettings.policies), returnDays: 14 } }
    const page = resolveFacts(returns.document, factValues(changed))
    expect(page.intro).toMatch(/^You can return an item, or exchange it for another size, within 14 days of delivery/)
    // The menus follow the store's name and telephone.
    expect(JSON.stringify(startingSiteSettings().menus)).toContain('{{whatsappHref}}')
    expect(JSON.stringify(startingSiteSettings().menus)).toContain('About {{name}}')
  })

  it('keeps the size guide’s tables as they were, drawn from the size charts', () => {
    const guide = contentPages.find((p) => p.href === '/help/size-guide')!
    const charts = guide.blocks.filter((b) => b.type === 'sizeChart')
    expect(charts.map((b) => `${b.chart}/${b.unit ?? ''}`)).toEqual(['shirts/cm', 'shirts/in', 'tShirts/cm', 'tShirts/in'])
    const shirts = sizeChartTable(sizeCharts, 'shirts', 'cm')
    expect(shirts.caption).toBe('Shirt sizes, measurements in centimetres')
    expect(shirts.rows[1]).toEqual(['M', '40', '98–102', '107', '74', '44.5', '63.5'])
    expect(sizeChartTable(sizeCharts, 'shirts', 'in').rows[0]).toEqual(['S', '38', '36.5–38', '40', '28.5', '17', '24.5'])
    const tShirts = sizeChartTable(sizeCharts, 'tShirts', 'cm')
    expect(tShirts.caption).toBe('T-shirt sizes, measurements in centimetres')
    expect(tShirts.rows[1]).toEqual(['M', '40', '98–102', '107', '71', '46', '21'])
  })
})

/* ───────────────────────── Facts ───────────────────────── */

describe('facts', () => {
  it('each have a label and description for editors, and a value from the starting settings', () => {
    const names = new Set<string>()
    for (const fact of FACTS) {
      expect(names.has(fact.name), fact.name).toBe(false)
      names.add(fact.name)
      expect(fact.label.length).toBeGreaterThan(3)
      expect(fact.description).toMatch(/\.$/)
      // A fact whose setting starts empty is offered once it has a value.
      if ('whenSet' in fact) expect(factOptions(startingFacts).find((f) => f.name === fact.name), fact.name).toMatchObject({ offered: startingFacts[fact.name] !== '' })
      else expect(startingFacts[fact.name], fact.name).not.toBe('')
    }
    expect(startingFacts.returnDays).toBe('15')
    expect(startingFacts.expressFee).toBe('₹149')
    // The money rules (STITCHFORD.md §5).
    expect(startingFacts.freeDeliveryFrom).toBe('₹999')
    expect(startingFacts.deliveryFee).toBe('₹79')
    expect(startingFacts.codFee).toBe('₹49')
    expect(startingFacts.codMax).toBe('₹3,000')
    expect(startingFacts.season).toBe(store.season)
    // The telephone is written once in store.ts; its call and WhatsApp links follow it.
    expect(startingFacts.phoneLink).toBe(`[${store.clientServices.phone}](tel:+912269000418)`)
    expect(startingFacts.whatsappHref).toBe('https://wa.me/912269000418')
    expect(store.menuLinks.find((l) => l.label === 'Chat with us on WhatsApp')!.href).toBe(whatsappHref(store.clientServices.phone))
    expect(startingFacts.homeState).toBe('Maharashtra')
    expect(startingFacts.standardTimes).toBe('3 working days to Mumbai, Delhi NCR, Bengaluru and the rest of Maharashtra, 5 to the rest of India')
  })

  it('cover every value the written content took from src/content/facts.ts', async () => {
    const { facts, standIn } = await import('@/content/facts')
    const names = new Set(FACTS.map((f) => f.name as string))
    for (const key of Object.keys(facts).filter((k) => k !== 'standardDays')) expect(names.has(key), key).toBe(true)
    for (const key of Object.keys(standIn)) expect(names.has(key), key).toBe(true)
    for (const key of ['metro', 'sameState', 'rest', 'remote']) expect(names.has(`standardDays${key[0]!.toUpperCase()}${key.slice(1)}`)).toBe(true)
  })

  it('follow the settings, so stored words never need arithmetic on a fact', () => {
    const s: SiteSettings = copy(startingSettings)
    s.delivery.standardDays = { metro: 2, sameState: 4, rest: 6, remote: 9 }
    s.contact.gstin = '29ABCDE1234F1Z5'
    s.policies.expressCutoffHour = 15
    const values = factValues(s)
    expect(values.homeState).toBe('Karnataka')
    expect(values.standardTimes).toBe('2 working days to Mumbai, Delhi NCR and Bengaluru, 4 to the rest of Karnataka, 6 to the rest of India')
    expect(values.expressCutoff).toBe('3 pm')
  })

  it('offer the express facts only while express delivery is switched on, and keep their values all the same', () => {
    const off = factOptions(startingFacts, { expressOn: false })
    expect(off.filter((f) => !f.offered).map((f) => f.name)).toEqual(['cin', 'expressFee', 'expressCutoff'])
    expect(off.find((f) => f.name === 'expressFee')!.value).toBe('₹149')
    expect(factOptions(startingFacts, { expressOn: true }).filter((f) => !f.offered).map((f) => f.name)).toEqual(['cin'])
    // The money rules are offered whatever express does.
    for (const name of ['freeDeliveryFrom', 'deliveryFee', 'codFee', 'codMax', 'returnDays']) expect(off.find((f) => f.name === name), name).toMatchObject({ offered: true })
  })

  it('are filled in, and anything that is not one is found', () => {
    expect(withFacts('Returns within {{returnDays}} days, or {{ returnDays }}.', startingFacts)).toBe('Returns within 15 days, or 15.')
    expect(withFacts('{{returnDay}} days', startingFacts)).toBe('{{returnDay}} days')
    expect(unknownFacts('{{returnDay}} and {{returnDays}} and {{season}}')).toEqual(['returnDay'])
    expect(strayBraces('{{return days}}')).toBe(true)
    expect(strayBraces('{{returnDays}}')).toBe(false)
    expect(resolveFacts({ a: ['{{name}}'], b: 3 }, startingFacts)).toEqual({ a: [store.name], b: 3 })
    expect(tokenFacts.returnDays).toBe('{{returnDays}}')
  })

  it('are refused where they cannot be used, or when they do not exist', () => {
    expect(factProblems({ name: 'Shop {{name}}' }, { allowed: false })).toEqual([{ path: 'name', message: 'Details from Settings cannot be inserted in this field. Enter the text itself.' }])
    expect(factProblems({ lines: ['ok', 'within {{retrunDays}} days'] }, { allowed: true })[0]).toEqual({
      path: 'lines.1',
      message: '“retrunDays” is not recognised. To add a detail such as the return window, use Insert from Settings.',
    })
    expect(stringsIn({ a: { b: ['x', 'y'] } }).map((s) => s.path)).toEqual(['a.b.0', 'a.b.1'])
  })
})

/* ───────────────────────── Copy checks ───────────────────────── */

describe('the copy checks', () => {
  const field = (text: string, extra: Partial<CopyField> = {}): CopyField => ({ path: 'f', text, kind: 'text', links: true, ...extra })
  const sitePaths = { paths: ['/help/returns', '/help/delivery'] }

  it('accept an amount in any words, written or as a fact, and ask for the rupee sign', () => {
    // The shop sets each amount in its own face, whatever the words around it are set in (src/ui/Typeset).
    for (const text of ['Shirts from ₹699', 'Express for {{expressFee}}']) expect(checkCopy([field(text)], ctx)).toEqual({ problems: [], notes: [] })
    for (const text of ['Shirts from Rs. 699', 'Shirts from Rs 699', 'Shirts from INR 699']) {
      expect(checkCopy([field(text)], ctx).notes.map((n) => n.message), text).toEqual(['Write amounts with the rupee sign, for example ₹999.'])
    }
  })

  it('block words that promise express delivery while it is switched off (STITCHFORD.md §5)', () => {
    // The facts menu hid the express facts while express was off, but words typed with them were accepted.
    const words = field('Express next-day delivery for {{expressFee}} when you order by {{expressCutoff}}.')
    expect(checkCopy([words], { ...ctx, expressOn: false }).problems).toEqual([
      { path: 'f', message: '“expressFee” and “expressCutoff” are about express delivery, which is turned off in Settings, Policies. Please remove them.' },
    ])
    expect(checkCopy([field('Order by {{expressCutoff}}')], { ...ctx, expressOn: false }).problems[0]?.message).toBe(
      '“expressCutoff” is about express delivery, which is turned off in Settings, Policies. Please remove it.',
    )
    expect(checkCopy([words], { ...ctx, expressOn: true }).problems).toEqual([])
    // Facts that are not about express are judged as before.
    expect(checkCopy([field('Free delivery on orders of {{freeDeliveryFrom}} or more.')], { ...ctx, expressOn: false }).problems).toEqual([])
  })

  it('block links that go nowhere, photographs without a description and long descriptions for search engines', () => {
    const report = checkCopy(
      [
        field('Read [our policy](/help/retruns).', { path: 'a' }),
        field('Write to [us](ftp://x).', { path: 'b' }),
        { path: 'c', text: '/help/delivery#times', kind: 'href' },
        { path: 'd', text: 'photo.jpg', kind: 'alt' },
        { path: 'e', text: 'x'.repeat(161), kind: 'meta' },
        { path: 'g', text: 'the-missing-shirt', kind: 'product' },
        { path: 'h', text: '/uploads/site/2026/a.jpg', kind: 'photo' },
        { path: 'i', text: '/images/editorial/linen-shirts-on-wooden-hangers.jpg', kind: 'photo' },
      ],
      { ...ctx, sitePaths, productSlugs: new Set(['the-oxford-shirt']) },
    )
    const errors = problemsByField(report)
    expect(Object.keys(errors).sort()).toEqual(['a', 'b', 'd', 'e', 'g', 'h'])
    expect(errors.a).toMatch(/there is no page at \/help\/retruns/i)
    expect(errors.e).toMatch(/160 characters/)
  })

  it('note what was there before the change and leads nowhere, as the shop leaves it out, and refuse the same when it is new', () => {
    const written: CopyField[] = [
      { path: 'menu', text: '/men/oxford-shirts?colour=blue', kind: 'href' },
      field('Compare [linen](/fabrics/linen#care) with [denim](/products/the-denim-shirt).', { path: 'words' }),
      { path: 'look', text: 'the-denim-shirt', kind: 'product' },
      { path: 'journal', text: 'linen-in-summer', kind: 'story' },
      { path: 'row', text: 'kurtas', kind: 'category' },
      { path: 'open', text: '/help/returns#refunds', kind: 'href' },
      { path: 'draft', text: '/journal/monsoon', kind: 'href' },
      { path: 'elsewhere', text: 'https://example.com/shirts', kind: 'href' },
      { path: 'chat', text: '{{whatsappHref}}', kind: 'href' },
    ]
    const index = { ...sitePaths, waiting: new Map([['/journal/monsoon', 'Monsoon']]) }
    const context = { ...ctx, sitePaths: index, productSlugs: new Set<string>() }
    expect(Object.keys(problemsByField(checkCopy(written, context)))).toEqual(['menu', 'words', 'look', 'journal', 'row'])

    const missing = missingIn(written, index)
    expect(missing).toEqual(['/men/oxford-shirts', '/fabrics/linen', '/products/the-denim-shirt', '/journal/linen-in-summer', '/men/kurtas'])
    const kept = (fields: CopyField[]) => checkCopy(fields, { ...context, sitePaths: { ...index, missing: new Set(missing) } })
    expect(kept(written).problems).toEqual([])
    expect(kept(written).notes.map((note) => `${note.path}: ${note.message}`)).toEqual([
      'menu: There is no page at /men/oxford-shirts. The link does not open until there is one.',
      'words: There is no page at /fabrics/linen. The link does not open until there is one.',
      'words: There is no page at /products/the-denim-shirt. The link does not open until there is one.',
      'look: The denim shirt is not in the catalogue, so it is left out. Remove it, or choose another product.',
      'journal: The story “Linen in summer” is not in the journal, so it is left out. Remove it, or choose another story.',
      'row: The category “Kurtas” is not in the catalogue, so it is left out. Remove it, or choose another category.',
      'draft: Monsoon is not published yet. The link does not open until it is.',
    ])
    // An address typed wrong beside them is still refused.
    expect(Object.keys(problemsByField(kept([...written, { path: 'typed', text: '/men/oxfrod-shirts', kind: 'href' }])))).toEqual(['typed'])
  })

  it('refuse a fact inside an address unless it is an address of its own, or an email address after mailto:', () => {
    // The review's case: "/{{season}}" read /about (a page) when it was saved, and another site once
    // the season was changed to "/x.example". A fact inside an address is judged as written.
    expect(withFacts('/{{season}}', { ...startingFacts, season: '/x.example' })).toBe('//x.example')
    expect(linkKind('//x.example')).toBeNull()
    const facts = { ...startingFacts, season: 'about' }
    const refused = checkCopy(
      [
        { path: 'a', text: '/{{season}}', kind: 'href' },
        { path: 'b', text: '{{name}}', kind: 'href' },
        { path: 'c', text: '/{{email}}', kind: 'href' },
        { path: 'd', text: 'https://wa.me/{{phone}}', kind: 'href' },
        field('Read [about us](/{{season}}).', { path: 'e' }),
        field('Call [us]({{phoneLink}}).', { path: 'g' }),
      ],
      { facts, sitePaths: { paths: ['/about', '/help/returns'] } },
    )
    const errors = problemsByField(refused)
    expect(Object.keys(errors).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'g'])
    expect(errors.a).toBe('“Season” cannot be part of an address. Enter the address in full, or insert “Telephone link address” or “WhatsApp link address” from Settings.')
    expect(errors.c).toBe('“Email address” can only be used in an address directly after mailto:, for example mailto:{{email}}.')
    expect(errors.e).toMatch(/^The link “about us”: “season” cannot be part of an address/i)

    const accepted = checkCopy(
      [
        { path: 'a', text: '{{whatsappHref}}', kind: 'href' },
        { path: 'b', text: '{{phoneHref}}', kind: 'href' },
        { path: 'c', text: 'mailto:{{email}}', kind: 'href' },
        { path: 'd', text: '{{whatsappHref}}?text=Hello', kind: 'href' },
        field('Write to [us](mailto:{{email}}), [WhatsApp]({{whatsappHref}}) or {{phoneLink}}, about {{season}}.', { path: 'e' }),
      ],
      { facts, sitePaths: { paths: ['/about'] } },
    )
    expect(accepted.problems).toEqual([])
    // Only the facts marked for addresses may be part of one.
    expect(FACTS.filter((f) => 'address' in f).map((f) => f.name).sort()).toEqual(['email', 'phoneHref', 'whatsappHref'])
    // The editor's own check says the same as the address is typed.
    expect(addressProblem('/{{season}}', choices('/about'))).toMatch(/“Season” cannot be part of an address/)
    expect(addressProblem('mailto:{{email}}', choices('/about'))).toBeNull()
    // Every address of the starting menus is a link the footer and menus can show.
    const menus = resolveFacts(startingSiteSettings().menus, startingFacts)
    const hrefs: string[] = []
    const walk = (value: unknown, key?: string): void => {
      if (typeof value === 'string' && key === 'href') hrefs.push(value)
      else if (Array.isArray(value)) value.forEach((item) => walk(item))
      else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => walk(v, k))
    }
    walk(menus)
    expect(hrefs.length).toBeGreaterThan(20)
    for (const href of hrefs) expect(linkKind(href), href).not.toBeNull()
  })

  it('refuse what is written like a link and is not read as one, with how to add it', () => {
    const said = (text: string) => problemsByField(checkCopy([field(text)], { ...ctx, sitePaths: { paths: ['/help/size-guide'] } })).f
    expect(said('See [our size guide](our size guide) first.')).toBe('“[our size guide](our size guide)” is not recognised as a link. Please remove it and use Add link.')
    // A table's cells have no Add link: the link is typed.
    const table = blockFields([{ type: 'table', caption: 'Sizes', head: ['Size', 'Chest'], rows: [['S', '38'], ['M', '[Size guide](size guide)']] }], 'blocks')
    expect(problemsByField(checkCopy(table, ctx))).toEqual({ 'blocks.0.rows.1.1': '“[Size guide](size guide)” is not recognised as a link. Write a link as [words](address), with no spaces in the address.' })
    // A long one is named by its beginning.
    expect(said(`See [our size guide](${'and then the rest of the paragraph, '.repeat(10)}`)).toBe('“[our size guide](and then the rest of the paragraph, and th…” is not recognised as a link. Please remove it and use Add link.')
    // The address is what is wrong: said first, as for any link.
    expect(said('See [our size guide](/help/size-gide) or [us](call us).')).toMatch(/^The link “our size guide”: there is no page at \/help\/size-gide/)
    // Round brackets in pairs, and a fact with spaces inside its braces, are read.
    for (const text of ['See [our size guide](/help/size-guide?from=(home)).', 'Read about [Madras](https://en.wikipedia.org/wiki/Madras_(cloth)).', 'Write to [us](mailto:{{ email }}) or call {{phoneLink}}.', '[38] (S) to [44] (XL)']) expect(said(text), text).toBeUndefined()
    // Where no link can be used, none is saved: customers would read its brackets.
    for (const text of ['See [our size guide](our size guide).', 'See [our size guide](/help/size-guide).']) {
      const plain = checkCopy([field(text, { links: undefined })], ctx)
      expect(problemsByField(plain), text).toEqual({ f: 'Links cannot be used in this field. Please remove the brackets and the address.' })
      expect(plain.notes, text).toEqual([])
    }
    // Brackets that are no link stay a note, and the size in brackets none.
    expect(checkCopy([field('Made in [CITY].', { links: undefined })], ctx)).toMatchObject({ problems: [], notes: [{ message: expect.stringContaining('square brackets') }] })
    expect(checkCopy([field('Size [38] (S).', { links: undefined })], ctx)).toEqual({ problems: [], notes: [] })
  })

  it('note house style without blocking', () => {
    const report = checkCopy([field('Click here to shop now! [SALE] Oxford · Linen. Free shipping on your favorite color.')], ctx)
    expect(report.problems).toEqual([])
    const notes = report.notes.map((n) => n.message).join(' ')
    for (const word of ['exclamation', 'square brackets', 'phrase', 'Avoid “Click here”', 'Delivery', 'American spelling']) expect(notes).toContain(word)
  })

  it('check the starting pages and stories without a problem', () => {
    // The office's index of site addresses lists every fabric's page too (readEditorialPaths), which the fabric guide links to.
    const sitePaths = { paths: [...contentPages.map((p) => p.href), ...journalStories.map((s) => s.href), ...PRODUCTS.map((p) => `/products/${p.slug}`), ...CATEGORIES.map((c) => `/${c.side}/${c.slug}`), '/fabrics', ...FABRICS.map((f) => `/fabrics/${f.slug}`)] }
    for (const page of startingPages()) {
      expect(problemsByField(checkCopy(pageFields(page.document), { ...ctx, sitePaths })), page.href).toEqual({})
    }
    for (const story of startingStories()) {
      expect(problemsByField(checkCopy(storyFields(story.document), { ...ctx, sitePaths })), story.slug).toEqual({})
    }
  })

  it('run with the schema and the facts before a document is saved', () => {
    const definition = documentDefinition('settings.announcement')
    const value = { on: true, text: 'Returns within {{returnDays}} days of delivery, with doorstep pickup!', shortText: 'Free returns within {{returnDayz}} days', link: { label: 'Read about returns', href: '/help/retruns' } }
    const result = checkValue(definition.schema, value, { copy: definition.copy, factsAllowed: definition.facts, context: { ...ctx, sitePaths } })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.problems['shortText']).toMatch(/“returnDayz” is not recognised/)
    expect(result.problems['link.href']).toMatch(/no page at \/help\/retruns/)
    expect(result.notes.map((n) => n.path)).toContain('text')
  })

  it('find site addresses by their page', () => {
    expect(pagePath('/help/returns#refunds')).toBe('/help/returns')
    expect(isKnownSitePath('/help/returns/', { paths: ['/help/returns'] })).toBe(true)
    expect(isKnownSitePath('/bag', { paths: [] })).toBe(true)
    expect(isKnownSitePath('/help/nothing', { paths: ['/help/returns'] })).toBe(false)
  })
})

/* ───────────────────────── Contrast ───────────────────────── */

describe('the contrast check', () => {
  it('passes the dye book in tokens.css', () => {
    expect(contrastFailures(roleColours(tokens)).map(contrastMessage)).toEqual([])
  })

  it('refuses a palette that fails, naming the pair', () => {
    const failures = contrastFailures(roleColours(tokens, { '--c-graphite': '#9aa0b0' }))
    expect(failures.length).toBeGreaterThan(0)
    // The wording staff read on Settings, Appearance (the ratio rounded down, so a pair just short never reads as passing).
    expect(contrastMessage(failures[0]!)).toMatch(/^Secondary text on the page background is too faint to read\. Contrast: \d(\.\d)? to 1 \(minimum 4\.5 to 1\)\.$/)
  })
})

/* ───────────────────────── Versions ───────────────────────── */

describe('versions in words', () => {
  const now = new Date('2026-10-30T15:00:00+05:30')
  it('say who saved first, and when', () => {
    expect(conflictMessage('Priya Nair', new Date('2026-10-30T15:40:00+05:30'), now)).toBe('Priya Nair saved this at 3:40 pm. Open the latest version to see their changes.')
    // The person's own change, on another tab.
    expect(conflictMessage('Priya Nair', new Date('2026-10-30T15:40:00+05:30'), now, true)).toBe('You saved this at 3:40 pm. Open the latest version to see your changes.')
    expect(conflictMessage(null, new Date('2026-10-29T18:00:00+05:30'), now)).toBe('Another member of staff saved this yesterday at 6 pm. Open the latest version to see their changes.')
    expect(whenPhrase(new Date('2026-10-27T09:05:00+05:30'), now)).toBe('on Tuesday 27 October at 9:05 am')
    expect(whenPhrase(new Date('2026-10-29T18:00:00+05:30'), now)).toBe('yesterday at 6 pm')
  })

  it('describe a draft and the version on the shop', () => {
    const at = new Date('2026-10-30T15:40:00+05:30')
    expect(draftLine({ hasDraft: true, isPublished: true, updatedAt: at, updatedBy: 'Arjun Shah', publishedAt: null, publishedBy: null, scheduledAt: null, scheduledBy: null }, now)).toBe(
      'Draft saved at 3:40 pm by Arjun Shah, not yet published.',
    )
    expect(draftLine({ hasDraft: false, isPublished: true, updatedAt: at, updatedBy: 'Arjun Shah', publishedAt: at, publishedBy: 'Arjun Shah', scheduledAt: null, scheduledBy: null }, now)).toBe(
      'Published today at 3:40 pm by Arjun Shah.',
    )
    expect(draftLine({ hasDraft: false, isPublished: false, updatedAt: at, updatedBy: null, publishedAt: null, publishedBy: null, scheduledAt: null, scheduledBy: null }, now)).toBe('Not published yet.')
    expect(changedLine(null, null, now)).toBe('Not changed yet.')
    expect(changedLine(at, 'Priya Nair', now)).toBe('Last changed today at 3:40 pm by Priya Nair.')
  })
})

/* ───────────────────────── Photographs ───────────────────────── */

describe('editorial photographs', () => {
  it('are sized from images.json when built in, and from what is stored with them when uploaded', () => {
    expect(editorialImage({ src: '/images/editorial/linen-shirts-on-wooden-hangers.jpg' })).toEqual(staticImage('/images/editorial/linen-shirts-on-wooden-hangers.jpg'))
    expect(builtInImageSize('/images/editorial/linen-shirts-on-wooden-hangers.jpg')).not.toBeNull()
    expect(editorialImage({ src: '/uploads/site/2026/a.jpg', width: 2000, height: 1333 })).toEqual({ src: '/uploads/site/2026/a.jpg', width: 2000, height: 1333 })
    expect(() => editorialImage({ src: '/uploads/site/2026/a.jpg' })).toThrow(/No size/)
    expect(() => editorialImage({ src: '/images/editorial/nothing.jpg' })).toThrow(/Unknown image/)
  })
})

/* ───────────────────────── Editors ───────────────────────── */

describe('the editors’ helpers', () => {
  it('read and change a value at a field path without touching the original', () => {
    const value = { link: { label: 'Book', href: '/x' }, rows: [{ title: 'a' }, { title: 'b' }] }
    expect(getIn(value, 'rows.1.title')).toBe('b')
    const next = setIn(value, 'rows.1.title', 'c')
    expect(next.rows[1]!.title).toBe('c')
    expect(value.rows[1]!.title).toBe('b')
    expect(next.link).toBe(value.link)
    expect(setIn(value, 'link.href', '/y').link).toEqual({ label: 'Book', href: '/y' })
  })

  it('move, remove and insert rows, and keep the server’s problems beside the rows they were about', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moveItem(['a', 'b'], 1, 9)).toEqual(['a', 'b'])
    expect(removeItem(['a', 'b', 'c'], 1)).toEqual(['a', 'c'])
    expect(insertItem(['a', 'c'], 'b', 1)).toEqual(['a', 'b', 'c'])
    expect(errorsUnder({ 'link.href': 'No page', link: 'Whole', text: 'Long' }, 'link')).toEqual({ href: 'No page', '': 'Whole' })
    // Row 2 moved to the top: its problem follows it; row 0's problem moves down.
    expect(errorsAfterReorder({ 'rows.2.title': 'Two', 'rows.0.title': 'Zero', text: 'Other' }, 'rows', [2, 0, 1])).toEqual({ 'rows.0.title': 'Two', 'rows.1.title': 'Zero', text: 'Other' })
    // A removed row's problem goes with it.
    expect(errorsAfterReorder({ 'rows.1.title': 'One' }, 'rows', [0, 2])).toEqual({})
    // A change inside a row, or a row added at the end, moves nothing: the editors keep showing the
    // form's own problems, so a corrected field drops its problem at once (own-15).
    expect(rowsMoved([0, 1, 2])).toBe(false)
    expect(rowsMoved([0, 1, -1])).toBe(false)
    expect(rowsMoved([])).toBe(false)
    expect(rowsMoved([1, 0])).toBe(true)
    expect(rowsMoved([0, 2])).toBe(true)
    expect(rowsMoved([0, -1, 1])).toBe(true)
  })

  it('check an address as it is typed', () => {
    const paths = choices('/help/returns', '/help/delivery')
    expect(addressProblem('/help/returns#refunds', paths)).toBeNull()
    expect(addressProblem('/bag', paths)).toBeNull()
    expect(addressProblem('/help/retruns', paths)).toBe('There is no page at /help/retruns. Check the address, or choose a page from the list.')
    expect(addressProblem('javascript:alert(1)', paths)).toMatch(/Enter an address in the shop/)
    expect(addressProblem('{{whatsappHref}}', paths)).toBeNull()
    expect(addressProblem('tel:+912269000418', paths)).toBeNull()
    // As a number and a web address are written and pasted: kept as the shop can open them.
    expect(addressProblem('tel:+91 (22) 6900 0418', paths)).toBeNull()
    expect(addressProblem('https://wa.me/919820041873?text=Hello there', paths)).toBeNull()
    expect(hrefSchema.parse(' tel:+91 (22) 6900 0418 ')).toBe('tel:+912269000418')
    expect(hrefSchema.parse('https://wa.me/919820041873?text=Hello there')).toBe('https://wa.me/919820041873?text=Hello%20there')
    expect(hrefSchema.safeParse('/help/ returns').success).toBe(false)
  })

  it('list what a link can open by name, with what is off the shop marked, and find it by its words', () => {
    const list: LinkChoice[] = [
      { href: '/help/returns', name: 'Returns and refunds', group: 'Pages' },
      { href: '/offers/diwali', name: 'Diwali', group: 'Pages', off: 'unpublished' },
      { href: '/men/t-shirts', name: 'T-shirts', group: 'Collections', off: 'hidden' },
      { href: '/products/the-linen-shirt', name: 'The Linen Shirt', group: 'Products' },
    ]
    expect(list.map(choiceName)).toEqual(['Returns and refunds', 'Diwali (not published)', 'T-shirts (hidden)', 'The Linen Shirt'])
    expect(choicesMatching(list, '').map((g) => [g.group, g.choices.length])).toEqual([
      ['Pages', 2],
      ['Collections', 1],
      ['Products', 1],
    ])
    expect(choicesMatching(list, 'shirt').flatMap((g) => g.choices.map((c) => c.href))).toEqual(['/men/t-shirts', '/products/the-linen-shirt'])
    expect(choicesMatching(list, 'refunds returns').flatMap((g) => g.choices.map((c) => c.href))).toEqual(['/help/returns'])
    expect(choicesMatching(list, 'gloves')).toEqual([])
    // What is hidden, and what is not published yet, can be linked to; the checks note the second.
    expect(addressProblem('/men/t-shirts', list)).toBeNull()
    expect(addressProblem('/offers/diwali', list)).toBeNull()
    expect(waitingAt('/offers/diwali#shirts', siteIndexOf(list))).toBe('Diwali')
    const report = checkCopy([{ path: 'f', text: 'See [Diwali](/offers/diwali).', kind: 'text', links: true }, { path: 'href', text: '/offers/diwali', kind: 'href' }], { facts: startingFacts, sitePaths: siteIndexOf(list) })
    expect(report.problems).toEqual([])
    expect(report.notes).toEqual([
      { path: 'f', message: 'Diwali is not published yet. The link does not open until it is.' },
      { path: 'href', message: 'Diwali is not published yet. The link does not open until it is.' },
    ])
  })

  it('name a link already there that has no page, without offering it to another link', () => {
    const list: LinkChoice[] = [{ href: '/men/new-in', name: 'New in', group: 'Collections' }, missingChoice('/men/oxford-shirts'), missingChoice('/help/shirt-care')]
    expect(list.map(choiceName)).toEqual(['New in', '/men/oxford-shirts (no page)', '/help/shirt-care (no page)'])
    expect(list.map((choice) => choice.group)).toEqual(['Collections', 'Collections', 'Pages'])
    expect(choicesMatching(list, '').flatMap((g) => g.choices.map((c) => c.href))).toEqual(['/men/new-in'])
    expect(addressProblem('/men/oxford-shirts#fit', list)).toBeNull()
    expect(addressProblem('/men/linen-shirts', list)).toBe('There is no page at /men/linen-shirts. Check the address, or choose a page from the list.')
  })

  it('keep a link to an old address, which opens the page it leads to, without offering it', () => {
    const list: LinkChoice[] = [
      { href: '/men/office-shirts', name: 'Office shirts', group: 'Collections' },
      { href: '/men/formal-shirts', name: 'Office shirts', group: 'Collections', off: 'old' },
    ]
    expect(list.map(choiceName)).toEqual(['Office shirts', 'Office shirts (old address)'])
    expect(choicesMatching(list, 'shirts').flatMap((g) => g.choices.map((c) => c.href))).toEqual(['/men/office-shirts'])
    expect(addressProblem('/men/formal-shirts#fit', list)).toBeNull()
    const words = [{ path: 'f', text: 'See our [office shirts](/men/formal-shirts).', kind: 'text' as const, links: true }]
    expect(checkCopy(words, { facts: startingFacts, sitePaths: siteIndexOf(list) })).toEqual({ problems: [], notes: [] })
    expect(missingIn(words, siteIndexOf(list))).toEqual([])
  })

  it('list versions in words, the one open now without Restore', () => {
    const now = new Date('2026-10-29T10:10:00Z')
    const rows = historyRows(
      [
        { id: 9, version: 3, state: 'published', note: null, createdAt: new Date('2026-10-29T10:00:00Z'), staffName: 'Priya Nair', holds: 'shop', current: true },
        { id: 1, version: 1, state: 'published', note: 'Starting content', createdAt: new Date('2026-10-21T12:30:00Z'), staffName: null, holds: null, current: false },
      ],
      now,
    )
    expect(rows[0]).toEqual({ id: 9, version: 3, label: 'Published', when: 'Today, 3:30 pm', by: 'Priya Nair', sentence: 'Version 3, published today at 3:30 pm by Priya Nair', mark: 'In the shop', current: true })
    expect(rows[1]).toMatchObject({ label: 'Published: Starting content', by: 'Initial setup', sentence: 'Version 1, published on 21 October at 6 pm during initial setup', current: false })
  })
})

describe('the credit under a photograph', () => {
  it('names a credited photographer, and nothing for generic stock or the store’s own photographs', () => {
    expect(photographCreditLine('Studio Kala', ['Stitchford'])).toBe('Photograph by Studio Kala.')
    expect(photographCreditLine('  A. Rao.  ', ['Stitchford'])).toBe('Photograph by A. Rao.')
    expect(photographCreditLine(null, ['Stitchford'])).toBeNull()
    expect(photographCreditLine(' ', ['Stitchford'])).toBeNull()
    expect(photographCreditLine('Pexels', ['Stitchford'])).toBeNull()
    expect(photographCreditLine('Stitchford', ['Loom', 'Stitchford'])).toBeNull()
  })
})
