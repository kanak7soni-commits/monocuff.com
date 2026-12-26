/**
 * The catalogue lists, the appearance and the newsletter as the office edits them (pure parts):
 * the size charts' checks in plain words and the editor's cells both ways, a category's address
 * rules and its menu link, the menus without a hidden category's links, a fabric's form and its
 * wording for one side, the fabric grids by count, the dye book read from tokens.css, the contrast
 * refusal by colour, what the root layout sets on <html> (nothing for the starting appearance), and
 * the newsletter's CSV file, safe to open in a spreadsheet.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sizeCharts } from '@/content/size-charts'
import { csvCell, csvFile, maskedEmail, subscriberSource, subscribersCsv, subscribersFileName } from '@/lib/admin-newsletter'
import {
  appearanceFailures,
  appearanceProblems,
  appearanceStyle,
  paperStyle,
  colourCode, colourName,
  contrastReport,
  dyeBookFrom,
  houseFaceVariable,
  paletteOf,
  rolesOf,
  ROLE_WORDS,
  startingAppearance,
  themeColourOf,
  storyGroundsLeftOut,
} from '@/lib/site/appearance'
import { JOURNAL_THEMES } from '@/lib/site/content'
import {
  categoryAddressProblem,
  categoryDetailsSchema,
  categoryFields,
  categoryPath,
  fabricAddressProblem,
  fabricIndexForm,
  fabricIndexSizes,
  fabricSchema,
  fabricWording,
  menusLeading,
  menuWithCategory,
  newCategorySchema,
  otherFabricsForm,
  suggestedCategoryAddress,
  swatchAlt,
  swatchCaption,
} from '@/lib/site/catalogue'
import { ILLUSTRATION_NOTE, isIllustration, photoCredit } from '@/lib/images'
import { colourDifference, CONTRAST_PAIRS, contrastMessage, contrastRatio, ratioWords } from '@/lib/site/contrast'
import { checkCopy } from '@/lib/site/copy-checks'
import type { FactValues } from '@/lib/site/facts'
import { appearanceSettingsSchema, NAMED_COLOURS, type AppearanceSettings } from '@/lib/site/settings'
import { addMeasurement, blankRow, CHART_DEFINITIONS, cellsToCharts, chartsToCells, editorColumns, numberOrText, removeMeasurement, restoreMeasurement } from '@/lib/site/size-chart-editing'
import { sizeChartsSchema, sizeChartTable, type SizeCharts } from '@/lib/site/size-charts'
import { startingSettings } from '@/lib/site/starting-settings'
import { productCrumbs } from '@/lib/product-page'
import { conversionLine, sizeGuideTable, sizeRangeLine, STARTING_BODY_CHARTS, usualSizeOptions } from '@/lib/size-chart'
import { appearanceFromTokens } from '@/server/site/starting-content'
import { HOUSE_FACES, STARTING_HOUSE_FACE } from '@/theme/faces'
import { store } from '@/theme/store'

const root = join(__dirname, '..', '..')
const tokens = readFileSync(join(root, 'src', 'theme', 'tokens.css'), 'utf8')
const book = dyeBookFrom(tokens)
const NO_FACTS = {} as FactValues

/** The schema's problems, by path, the first for each. */
function problems(value: unknown): Record<string, string> {
  const parsed = sizeChartsSchema.safeParse(value)
  if (parsed.success) return {}
  const out: Record<string, string> = {}
  for (const issue of parsed.error.issues) out[issue.path.map(String).join('.')] ??= issue.message
  return out
}

const charts = (): SizeCharts => structuredClone(sizeCharts) as unknown as SizeCharts

/* ───────────────────────── Size charts ───────────────────────── */

describe('the size charts', () => {
  it('accept the starting chart, and turn it into the size guide page’s tables in centimetres and inches', () => {
    expect(problems(sizeCharts)).toEqual({})
    const table = sizeChartTable(charts(), 'shirts')
    expect(table.caption).toBe('Shirt sizes, measurements in centimetres')
    expect(table.head).toEqual(['Size', 'Indian size', 'Fits chest', 'Shirt chest', 'Length', 'Shoulder', 'Sleeve'])
    expect(table.rows[1]).toEqual(['M', '40', '98–102', '107', '74', '44.5', '63.5'])
    const inches = sizeChartTable(charts(), 'shirts', 'in')
    expect(inches.caption).toBe('Shirt sizes, measurements in inches')
    expect(inches.rows[1]).toEqual(['M', '40', '38.5–40', '42', '29', '17.5', '25'])
    expect(table.rows.map((row) => (row as string[])[0])).toEqual(['S', 'M', 'L', 'XL', 'XXL', '3XL'])
  })

  it('say in plain words what is out of order, on the cell that shows it', () => {
    const smaller = charts()
    smaller.shirts[2]!.chestIn = 40
    expect(problems(smaller)).toEqual({ 'shirts.2.chestIn': 'The Indian size for size L must be larger than for size M.' })

    const same = charts()
    same.shirts[2] = { ...same.shirts[2]!, fitsChestCm: [103, 106], chestCm: same.shirts[1]!.chestCm }
    expect(problems(same)['shirts.2.chestCm']).toBe('The shirt’s chest for size L must be larger than for size M.')

    const tight = charts()
    tight.shirts[1]!.chestCm = 102
    expect(problems(tight)['shirts.1.chestCm']).toBe('The shirt’s chest for size M must be larger than the largest chest it fits.')

    const twice = charts()
    twice.shirts[1]!.size = 'S'
    expect(problems(twice)['shirts.1.size']).toBe('Size S is already in the chart. Each size must be different.')
  })

  it('check ranges run from the smaller measurement to the larger, and start higher than the size before', () => {
    const backwards = charts()
    backwards.shirts[1]!.fitsChestCm = [102, 97]
    expect(problems(backwards)['shirts.1.fitsChestCm.1']).toBe('For size M, “Fits chest to” must be larger than “Fits chest from”.')

    const overlap = charts()
    overlap.shirts[2]!.fitsChestCm = [96, 108]
    expect(problems(overlap)['shirts.2.fitsChestCm.0']).toBe('The chest for size L must start higher than for size M.')
  })

  it('refuse words where numbers go, whole numbers where they must be whole, and empty charts', () => {
    const cells = chartsToCells(charts())
    cells.rows.shirts[0]!.chestCm = 'wide'
    cells.rows.shirts[1]!.chestIn = '40.5'
    const out = problems(cellsToCharts(cells))
    expect(out['shirts.0.chestCm']).toBe('Enter the shirt’s chest as a number.')
    expect(out['shirts.1.chestIn']).toBe('Enter the Indian size as a whole number.')

    const empty = { ...charts(), shirts: [] }
    expect(problems(empty).shirts).toBe('The shirt chart must have at least one size.')
  })

  it('keep the cells as typed in the editor and turn them back into the charts exactly', () => {
    const cells = chartsToCells(charts())
    expect(cells.rows.shirts[0]).toEqual({ size: 'S', chestIn: '38', 'fitsChestCm.0': '93', 'fitsChestCm.1': '97', chestCm: '102', lengthCm: '72', shoulderCm: '43', sleeveCm: '62' })
    expect(cells.extra.shirts).toEqual([])
    expect(cellsToCharts(cells)).toEqual(sizeCharts)
    expect(numberOrText(' 7½ ')).toBe(7.5)
    expect(numberOrText('38,5')).toBe(38.5)
    expect(numberOrText('about 40')).toBe('about 40')
    for (const chart of CHART_DEFINITIONS) expect(Object.keys(blankRow(chart))).toEqual(chart.columns.map((c) => c.key))
  })

  it('take measurements of the shop’s own: named once, a number for every size, shown after the chart’s columns', () => {
    let editor = addMeasurement(chartsToCells(charts()), 'shirts')
    editor = { ...editor, extra: { ...editor.extra, shirts: [{ label: 'Collar', unit: 'cm' }] } }
    expect(editorColumns(CHART_DEFINITIONS[0]!, editor.extra.shirts).at(-1)).toEqual({ key: 'more.0', label: 'Collar (cm)', long: 'Collar in centimetres', kind: 'number' })
    // Every size needs its number, as typed.
    expect(problems(cellsToCharts(editor))['shirts.0.more.0']).toBe('Enter a number, for example 81 or 81.5.')
    editor = { ...editor, rows: { ...editor.rows, shirts: editor.rows.shirts.map((row, i) => ({ ...row, 'more.0': String(38 + i) })) } }
    const stored = cellsToCharts(editor) as SizeCharts
    expect(problems(stored)).toEqual({})
    expect(stored.extra).toEqual({ shirts: [{ label: 'Collar', unit: 'cm' }] })
    expect(stored.shirts[1]!.more).toEqual([39])
    // The size guide page gives it in the table's unit, after the chart's own columns.
    const table = sizeChartTable(stored, 'shirts')
    expect(table.head.at(-1)).toBe('Collar')
    expect(table.rows[1]).toEqual(['M', '40', '98–102', '107', '74', '44.5', '63.5', '39'])
    expect(table.numeric?.at(-1)).toBe(true)
    expect((sizeChartTable(stored, 'shirts', 'in').rows[1] as string[]).at(-1)).toBe('15.5')
    // The drawer adds it to the body measurements, in the unit chosen.
    const drawer = sizeGuideTable({ system: 'shirt', sizes: ['M'], unit: 'in', charts: stored })!
    expect(drawer.columns.map((c) => c.label)).toEqual(['Size', 'Indian size', 'Fits chest', 'Collar'])
    expect(drawer.rows[0]!.cells).toEqual(['M', '40', '38½–40', '15½'])
    // Back into the editor as they were.
    expect(chartsToCells(stored).rows.shirts[1]!['more.0']).toBe('39')
  })

  it('refuse a measurement named twice, after one of the chart’s own columns, without a name or too large', () => {
    const base = charts()
    const twice = { ...base, extra: { shirts: [{ label: 'Collar', unit: 'cm' as const }, { label: 'collar', unit: 'in' as const }] }, shirts: base.shirts.map((row) => ({ ...row, more: [40, 16] })) }
    expect(problems(twice)['extra.shirts.1.label']).toBe('collar is already in this chart. Each measurement must be different.')
    const own = { ...base, extra: { shirts: [{ label: 'Sleeve', unit: 'cm' as const }] }, shirts: base.shirts.map((row) => ({ ...row, more: [62] })) }
    expect(problems(own)['extra.shirts.0.label']).toBe('Sleeve is already a column of this chart. Choose another name.')
    const nameless = { ...base, extra: { shirts: [{ label: ' ', unit: 'cm' as const }] }, shirts: base.shirts.map((row) => ({ ...row, more: [40] })) }
    expect(problems(nameless)['extra.shirts.0.label']).toBe('Enter a name, for example Hem width.')
    const huge = { ...base, extra: { shirts: [{ label: 'Collar', unit: 'in' as const }] }, shirts: base.shirts.map((row) => ({ ...row, more: [400] })) }
    expect(problems(huge)['shirts.0.more.0']).toBe('Collar for size S must be 120 in or less.')
    const four = { ...base, extra: { shirts: ['A', 'B', 'C', 'D'].map((label) => ({ label, unit: 'cm' as const })) } }
    expect(problems(four)['extra.shirts']).toBe('A chart can have up to 3 additional measurements.')
  })

  it('remove a measurement with its cells, the later ones moving up, and put it back with Undo', () => {
    let editor = addMeasurement(addMeasurement(chartsToCells(charts()), 'shirts'), 'shirts')
    editor = { ...editor, extra: { ...editor.extra, shirts: [{ label: 'Collar', unit: 'cm' }, { label: 'Cuff', unit: 'in' }] } }
    editor = { ...editor, rows: { ...editor.rows, shirts: editor.rows.shirts.map((row, i) => ({ ...row, 'more.0': String(38 + i), 'more.1': String(9 + i) })) } }
    const removed = removeMeasurement(editor, 'shirts', 0)
    expect(removed.extra.shirts).toEqual([{ label: 'Cuff', unit: 'in' }])
    expect(removed.rows.shirts[1]).toMatchObject({ 'more.0': '10' })
    expect(removed.rows.shirts[1]!['more.1']).toBeUndefined()
    const back = restoreMeasurement(removed, 'shirts', 0, { label: 'Collar', unit: 'cm' }, editor.rows.shirts.map((row) => row['more.0']!))
    expect(back).toEqual(editor)
    expect(addMeasurement(addMeasurement(back, 'shirts'), 'shirts').extra.shirts).toHaveLength(3)
  })

  it('feed the size guide on product pages: the lines under the size buttons, the table and the size finder follow an edited chart', () => {
    const edited = charts()
    edited.shirts[1] = { ...edited.shirts[1]!, chestIn: 39, fitsChestCm: [98, 100] }
    expect(conversionLine('shirt', 'M', edited)).toBe('M (39) fits a chest of 38½ to 39½ in (98 to 100 cm).')
    expect(conversionLine('shirt', 'M')).toBe('M (40) fits a chest of 38½ to 40 in (98 to 102 cm).')
    expect(sizeRangeLine('shirt', ['S', 'M'], edited)).toBe('Sizes S (38) to M (39) fit a chest of 36½ to 39½ in.')
    expect(usualSizeOptions('shirt', ['M'], edited)).toEqual([{ size: 'M', note: '39' }])
    const table = sizeGuideTable({ system: 'shirt', sizes: ['M'], unit: 'cm', charts: edited })
    expect(table?.rows[0]?.cells).toContain('98–100')
    expect(STARTING_BODY_CHARTS.shirts[1]!.chestIn).toBe(40)
  })
})

/* ───────────────────────── Categories ───────────────────────── */

describe('a category’s address', () => {
  it('is worked out from the name', () => {
    expect(suggestedCategoryAddress('Evening wear')).toBe('evening-wear')
    expect(suggestedCategoryAddress('Shirts & overshirts')).toBe('shirts-and-overshirts')
    expect(suggestedCategoryAddress('A'.repeat(60)).length).toBeLessThanOrEqual(40)
  })

  it('is refused in plain words: its form, New in and Sale, and an address a category already has', () => {
    expect(categoryAddressProblem('resort-shirts', 'men', ['oxford-shirts'])).toBeNull()
    expect(categoryAddressProblem('', 'men', [])).toBe('Enter the web address.')
    expect(categoryAddressProblem('e', 'men', [])).toBe('Use at least 2 characters for the web address.')
    expect(categoryAddressProblem('Evening_Wear', 'men', [])).toBe('Use lower-case letters, numbers and hyphens for the web address, for example resort-shirts.')
    expect(categoryAddressProblem('-evening', 'men', [])).toMatch(/^Use lower-case letters/)
    expect(categoryAddressProblem('x'.repeat(41), 'men', [])).toBe('Keep the web address to 40 characters.')
    expect(categoryAddressProblem('new-in', 'men', [])).toBe('/men/new-in is reserved for New in. Choose another web address.')
    expect(categoryAddressProblem('sale', 'men', [])).toBe('/men/sale is reserved for Sale. Choose another web address.')
    expect(categoryAddressProblem('linen-shirts', 'men', ['linen-shirts'])).toBe('There is already a page at /men/linen-shirts. Choose another web address.')
    expect(categoryPath('men', 'linen-shirts')).toBe('/men/linen-shirts')
    // A category stored as 'unisex' (none is made now) has no page of its own.
    expect(categoryPath('unisex', 'accessories')).toBeNull()
  })

  it('and its words are checked: a name of 32 characters at most, a description on one line', () => {
    expect(newCategorySchema.safeParse({ side: 'men', name: 'Evening wear', slug: ' Evening-Wear ', description: '', addToMenu: true, hidden: false }).data).toMatchObject({ slug: 'evening-wear', description: null })
    // The shop sells men's clothing: a category for any other side is refused, whatever is sent.
    for (const side of ['women', 'unisex', 'kids']) {
      expect(newCategorySchema.safeParse({ side, name: 'Kids', slug: 'kids', description: '', addToMenu: false, hidden: false }).error?.issues[0]?.message).toBe('The shop sells men’s clothing, so every category is for men.')
    }
    expect(categoryDetailsSchema.safeParse({ name: '', description: '' }).success).toBe(false)
    expect(categoryDetailsSchema.safeParse({ name: 'Evening wear', description: 'One line.\nTwo lines.' }).error?.issues[0]?.message).toBe('Keep the description on one line.')
    // A name may state an amount.
    expect(checkCopy(categoryFields({ name: 'Under ₹999', description: null }), { facts: NO_FACTS }).problems).toEqual([])
  })
})

describe('the menus and a category', () => {
  const men = startingSettings.menus.nav.men
  const categories = ['/men/oxford-shirts', '/men/linen-shirts', '/men/cuban-collar-shirts', '/men/formal-shirts', '/men/denim-shirts']

  it('adds a new category’s link after the side’s last category link, once', () => {
    const items = menuWithCategory(men, { label: 'Overshirts', href: '/men/overshirts' }, [...categories, '/men/overshirts'])
    const at = items.findIndex((item) => item.href === '/men/overshirts')
    const lastCategory = Math.max(...men.map((item, index) => (categories.includes(item.href) ? index : -1)))
    expect(lastCategory).toBeGreaterThan(0)
    expect(at).toBe(lastCategory + 1)
    expect(items).toHaveLength(men.length + 1)
    expect(menuWithCategory(items, { label: 'Overshirts', href: '/men/overshirts' }, categories)).toBe(items)
  })

  it('leaves the links to what is not on the shop out of every menu while the stored menus keep them', () => {
    const menus = structuredClone(startingSettings.menus)
    menus.footer.columns.push({ title: 'Linen shirts', links: [{ label: 'Linen shirts', href: '/men/linen-shirts' }] })
    menus.menuLinks.push({ label: 'Linen shirts', href: '/men/linen-shirts?sort=new' }, { label: 'Our store in Pune', href: 'https://example.com/pune' })
    const everything = new Set([...menus.nav.men, ...menus.menuLinks, ...menus.footer.columns.flatMap((c) => c.links)].map((l) => l.href.split('?')[0]!))
    expect(menusLeading(menus, everything)).toEqual(menus)
    // The category hidden, a page and the journal taken off.
    for (const gone of ['/men/linen-shirts', '/help/faqs', '/journal']) everything.delete(gone)
    const shown = menusLeading(menus, everything)
    const hrefs = JSON.stringify(shown)
    for (const gone of ['/men/linen-shirts', '/help/faqs', '"/journal"']) expect(hrefs).not.toContain(gone)
    expect(shown.footer.columns.map((c) => c.title)).not.toContain('Linen shirts')
    expect(shown.nav.men.map((item) => item.href)).toEqual(menus.nav.men.map((item) => item.href).filter((href) => href !== '/men/linen-shirts' && href !== '/journal'))
    // The shop's own screens and other sites are never looked up.
    expect(hrefs).toContain('/track')
    expect(hrefs).toContain('https://example.com/pune')
    expect(JSON.stringify(menus)).toContain('/men/linen-shirts')
  })

  it('leaves a hidden category out of a product page’s breadcrumb, which would otherwise lead to “not found”', () => {
    const piece = { name: 'The Cuban Collar Shirt', side: 'men' as const, category: { slug: 'cuban-collar-shirts', name: 'Cuban collar shirts' } }
    expect(productCrumbs({ ...piece, category: { ...piece.category, shown: true } })).toEqual(productCrumbs(piece))
    expect(productCrumbs(piece).map((crumb) => crumb.label)).toEqual(['Home', 'Cuban collar shirts', 'The Cuban Collar Shirt'])
    expect(productCrumbs({ ...piece, category: { ...piece.category, shown: false } })).toEqual([
      { label: 'Home', href: '/' },
      { label: 'The Cuban Collar Shirt', href: undefined },
    ])
  })
})

/* ───────────────────────── Fabrics ───────────────────────── */

const linen = {
  name: 'Irish linen',
  origin: 'Northern Ireland',
  weight: '190 g per metre',
  description: 'A close, dense linen woven in Northern Ireland. It creases less than most linen and softens with every wash.',
  usedFor: 'Shirts and dresses',
  swatch: { src: '/images/fabrics/irish-linen.jpg', alt: 'Irish linen, close up' },
  oneSide: { usedFor: { men: 'Shirts' } },
}

describe('a fabric', () => {
  it('takes a fabric as its editor sends it, with nothing in the fields left blank', () => {
    expect(fabricSchema.safeParse({ ...linen, weight: null, inSentence: null, searchTitle: null, searchDescription: null, knitted: false })).toMatchObject({
      success: true,
      data: { weight: null, inSentence: null, searchTitle: null, searchDescription: null, knitted: false },
    })
  })

  it('is checked with its swatch and its wording for one side, empty versions left out', () => {
    const parsed = fabricSchema.safeParse({ ...linen, oneSide: { usedFor: { women: '  ', men: 'Shirts' }, description: { women: '' } } })
    expect(parsed.success).toBe(true)
    expect(parsed.data?.oneSide).toEqual({ usedFor: { men: 'Shirts' } })
    const short = fabricSchema.safeParse({ ...linen, description: 'Linen.', swatch: { src: '', alt: '' } })
    const paths = short.error?.issues.map((i) => i.path.join('.'))
    expect(paths).toEqual(expect.arrayContaining(['description', 'swatch.src', 'swatch.alt']))
    expect(short.error?.issues.find((i) => i.path.join('.') === 'description')?.message).toBe('Enter a description of at least 20 characters.')
  })

  it('reads in the wording for the sides open: as stored with both, the one-side words with one (SIDES.md §9)', () => {
    const fabric = { ...linen, oneSide: { usedFor: { men: 'Shirts' } } }
    expect(fabricWording(fabric, 'both')).toBe(fabric)
    expect(fabricWording(fabric, 'women').usedFor).toBe('Shirts and dresses')
    expect(fabricWording(fabric, 'men').usedFor).toBe('Shirts')
    expect(fabricWording({ ...fabric, usedFor: null }, 'men').usedFor).toBeNull()
  })

  it('has an address refused in plain words, and a swatch description that defaults as the shop always said', () => {
    expect(fabricAddressProblem('cotton-seersucker', ['oxford-cotton'])).toBeNull()
    expect(fabricAddressProblem('oxford-cotton', ['oxford-cotton'])).toBe('There is already a fabric at /fabrics/oxford-cotton.')
    expect(fabricAddressProblem('Cotton Seersucker', [])).toMatch(/^Use lower-case letters/)
    expect(swatchAlt({ name: 'Oxford cotton' })).toBe('Oxford cotton, close up')
    expect(swatchAlt({ name: 'Oxford cotton', swatchAlt: 'Oxford cotton, its basket weave close up' })).toBe('Oxford cotton, its basket weave close up')
  })

  it('captions a large swatch with what it shows and its credit: a generated swatch says it is an illustration', () => {
    // The starting swatches are generated (credited to the store in images.json).
    const src = '/images/fabrics/oxford-cotton.jpg'
    expect(isIllustration(src)).toBe(true)
    expect(swatchCaption({ name: 'Oxford cotton' }, photoCredit(src))).toBe(`Oxford cotton, close up. ${ILLUSTRATION_NOTE}`)
    expect(swatchCaption({ name: 'Oxford cotton' }, 'Photograph by Anika Shah.')).toBe('Oxford cotton, close up. Photograph by Anika Shah.')
    // The store's own photograph has no credit to give, and the fabric's name heads the words beside it.
    expect(swatchCaption({ name: 'Oxford cotton' }, null)).toBeNull()
  })

  it('lays /fabrics out by count: in equal columns that leave no short row where it can, one or two beside the closing line', () => {
    // The starting five share one row from 768 px; with the T-shirts' jersey, two rows of three.
    expect(fabricIndexForm(5)).toEqual({ kind: 'columns', columns: 5 })
    expect(fabricIndexForm(6)).toEqual({ kind: 'columns', columns: 3 })
    expect(fabricIndexForm(8)).toEqual({ kind: 'columns', columns: 4 })
    expect(fabricIndexForm(4)).toEqual({ kind: 'columns', columns: 4 })
    expect(fabricIndexForm(3)).toEqual({ kind: 'columns', columns: 3 })
    expect(fabricIndexForm(2)).toEqual({ kind: 'beside' })
    expect(fabricIndexForm(1)).toEqual({ kind: 'beside' })
    expect(fabricIndexSizes({ kind: 'columns', columns: 3 })).toMatch(/^\(min-width: 1440px\) 421px/)
  })

  it('lays "Other fabrics" out in the short form for one to three, and in four columns for four', () => {
    expect(otherFabricsForm(4)).toEqual({ kind: 'four' })
    expect(otherFabricsForm(3)).toEqual({ kind: 'short', count: 3 })
    expect(otherFabricsForm(1)).toEqual({ kind: 'short', count: 1 })
    expect(otherFabricsForm(0)).toEqual({ kind: 'none' })
  })
})

/* ───────────────────────── Appearance ───────────────────────── */

const appearance = (colours: AppearanceSettings['colours'] = {}, rest: Partial<AppearanceSettings> = {}): AppearanceSettings => ({ colours, houseFace: STARTING_HOUSE_FACE, wordmarkTracking: null, ...rest })

describe('the dye book', () => {
  it('is read from tokens.css: every named colour, the roles that use each, and the wordmark’s spacing', () => {
    expect(Object.keys(book.colours).sort()).toEqual([...NAMED_COLOURS].sort())
    expect(book.roles['--ink']).toBe('ink')
    expect(book.roles['--ground']).toBe('oxford')
    expect(book.roles['--thread']).toBe('madras-green')
    expect(book.roles['--sale']).toBe('bengal-red')
    expect(book.wordmarkTracking).toBe(0.34)
    // The buttons are the ink until they have a colour of their own, so none is stored for them.
    expect(book.colours.button).toBe(book.colours.ink)
    expect({ ...appearanceFromTokens(tokens).colours, button: book.colours.ink }).toEqual(book.colours)
  })

  it('names each colour and says where it shows in the shop’s words, never a variable', () => {
    expect(colourName('oxford-deep')).toBe('Oxford deep')
    expect(colourName('madras-green')).toBe('Madras green')
    expect(colourName('inv-muted')).toBe('Secondary text on dark')
    expect(rolesOf(book, 'ink')).toEqual(expect.arrayContaining(['Text, icons and chosen sizes', 'The overlay behind side drawers and dialogs']))
    expect(rolesOf(book, 'oxford')).toContain('Page background')
    for (const key of NAMED_COLOURS) {
      const roles = rolesOf(book, key)
      expect(roles.length, key).toBeGreaterThan(0)
      for (const words of roles) expect(words).not.toMatch(/--|var\(|#[0-9a-f]{3}/i)
    }
    // Every pair of the contrast check is between roles the dye book names.
    for (const pair of CONTRAST_PAIRS) expect([book.roles[pair.text], book.roles[pair.ground]].every(Boolean), pair.label).toBe(true)
    expect(Object.values(ROLE_WORDS).every((words) => /^[A-Z“]/.test(words))).toBe(true)
  })
})

describe('the contrast check of a palette (DESIGN.md §4.3)', () => {
  it('passes the starting palette', () => {
    expect(appearanceFailures(appearance(), book)).toEqual([])
    expect(appearanceProblems(appearance(), book)).toEqual({})
    expect(contrastReport(appearance(), book).every((pair) => pair.ok)).toBe(true)
  })

  it('refuses faint muted text in plain words, beside the colour that was changed', () => {
    const faint = appearance({ graphite: '#9aa0b0' })
    const out = appearanceProblems(faint, book)
    expect(Object.keys(out)).toEqual(['colours.graphite'])
    expect(out['colours.graphite']).toMatch(/^Secondary text on the page background is too faint to read\. Contrast: \d(\.\d)? to 1 \(minimum 4\.5 to 1\)\.$/)
    const report = contrastReport(faint, book).filter((pair) => !pair.ok)
    expect(report.map((pair) => pair.label)).toEqual(expect.arrayContaining(['Secondary text on the page background', 'Secondary text on panels and side drawers']))
  })

  it('names the pair beside both colours when both were changed, and beside the colour in front when neither was', () => {
    const both = appearanceProblems(appearance({ ink: '#8a8f99', oxford: '#c8ccd2' }), book)
    expect(both['colours.ink']).toMatch(/^Text on the page background is too faint to read/)
    expect(both['colours.oxford']).toMatch(/too faint to read/)
  })

  it('says edges are too faint to see, plural labels with "are", and rounds the ratio down', () => {
    const edge = CONTRAST_PAIRS.find((pair) => pair.text === '--line')!
    expect(contrastMessage({ pair: edge, ratio: 2.87 })).toBe('Borders of fields and size buttons on the page background are too faint to see. Contrast: 2.8 to 1 (minimum 3 to 1).')
    const sale = CONTRAST_PAIRS.find((pair) => pair.label === 'Sale prices on the page background')!
    expect(contrastMessage({ pair: sale, ratio: 4.49 })).toBe('Sale prices on the page background are too faint to read. Contrast: 4.4 to 1 (minimum 4.5 to 1).')
    expect(ratioWords(3)).toBe('3')
    expect(ratioWords(4.999)).toBe('4.9')
  })
})

/** A dark look that passes the contrast check. */
const DARK_LOOK: AppearanceSettings['colours'] = {
  oxford: '#14181a',
  'oxford-deep': '#101314',
  poplin: '#1c2123',
  sky: '#26323c',
  ink: '#f2f4f3',
  graphite: '#b8c0bc',
  rule: '#3a4340',
  pencil: '#8a948f',
  'madras-green': '#86c8a6',
  'bengal-red': '#ff8a80',
  'marker-paper': '#1c2123',
}

describe('the background colours of journal stories', () => {
  it('are left out where the shop’s words cannot be read on them: all in a dark look, none in a light one', () => {
    expect(storyGroundsLeftOut(appearance(), book)).toEqual([])
    expect(storyGroundsLeftOut(appearance({ oxford: '#f2f0ec', 'bengal-red': '#8a2b22' }), book)).toEqual([])
    expect(appearanceFailures(appearance(DARK_LOOK), book)).toEqual([])
    expect(storyGroundsLeftOut(appearance(DARK_LOOK), book)).toEqual([...JOURNAL_THEMES])
  })

  it('are left out one by one, by the faintest words of the page', () => {
    // Secondary text at 4.5 to 1 on a white page: readable there, and not on a background a shade darker.
    const pale = appearance({ oxford: '#ffffff', poplin: '#ffffff', 'oxford-deep': '#ffffff', sky: '#ffffff', graphite: '#707070' })
    expect(appearanceFailures(pale, book).filter(({ pair }) => pair.text === '--ink-muted')).toEqual([])
    expect(storyGroundsLeftOut(pale, book)).toEqual([...JOURNAL_THEMES])
    expect(storyGroundsLeftOut(pale, { ...book, storyGrounds: { ...book.storyGrounds, rust: '#fffefe' } })).toEqual(['slate', 'sage'])
  })
})

describe('what the shop sets on <html>', () => {
  it('is nothing for the starting appearance, stored whole or left empty', () => {
    expect(appearanceStyle(appearance(), book)).toEqual({})
    expect(appearanceStyle(startingAppearance(book), book)).toEqual({})
    expect(appearanceStyle(appearanceFromTokens(tokens), book)).toEqual({})
    expect(appearanceStyle(appearance({ ink: book.colours.ink.toUpperCase() }), book)).toEqual({})
  })

  it('is each colour, face and spacing that differs, as custom properties', () => {
    expect(appearanceStyle(appearance({ 'bengal-red': '#8a2b22' }, { houseFace: 'castoro', wordmarkTracking: 0.4 }), book)).toEqual({
      '--c-bengal-red': '#8a2b22',
      '--font-house-face': 'var(--font-house-castoro)',
      '--tracking-wordmark': '0.4',
    })
    expect(houseFaceVariable('albert-sans')).toBe('--font-house')
    expect(houseFaceVariable('baskervville')).toBe('--font-house-baskervville')
    expect(houseFaceVariable('brygada-1918')).toBe('--font-house-brygada-1918')
  })

  it('keeps the drawings of products on light paper in a dark look: they are files, in ink of their own', () => {
    expect(appearanceStyle(appearance(DARK_LOOK), book)['--drawing-paper']).toBe(book.colours['marker-paper'])
    // Paper in a mid tone: the lines can be seen, not the green letters.
    expect(contrastRatio(book.colours.ink, '#8f9c94')).toBeGreaterThan(3)
    expect(appearanceStyle(appearance({ 'marker-paper': '#8f9c94' }), book)['--drawing-paper']).toBe(book.colours['marker-paper'])
    for (const paper of ['#ffffff', '#efe2c4', '#d9e5f0']) expect(appearanceStyle(appearance({ 'marker-paper': paper }), book)).toEqual({ '--c-marker-paper': paper })
  })

  it('prints a dark look in the starting colours, as its light words cannot be read on paper, and any other in its own', () => {
    expect(paperStyle(appearance(), book)).toBeNull()
    expect(paperStyle(appearance({ ink: '#1a2a4a', graphite: '#4a4a4a', button: '#f2c14e' }), book)).toBeNull()
    const paper = paperStyle(appearance({ ...DARK_LOOK, button: '#f2c14e' }), book)!
    expect(paper).toMatch(/^@media print\{:root\{.*\}\}$/)
    for (const name of Object.keys(DARK_LOOK) as (keyof typeof book.colours)[]) expect(paper).toContain(`--c-${name}:${book.colours[name]}!important`)
    expect(paper).toContain('--c-button:var(--c-ink)!important')
    expect(paper).toContain('--button-text:var(--c-poplin)!important')
    // Only what the look changed: the house face stays.
    expect(paper).not.toContain('--c-sprig')
    expect(paperStyle(appearance(DARK_LOOK, { houseFace: 'castoro' }), book)).not.toContain('font')
  })

  it('gives filled buttons their own colour with words that read on it, and the ink’s until they have one', () => {
    // An ink changed before buttons had a colour of their own takes them with it, as it did.
    expect(paletteOf(appearance({ ink: '#1a2a4a' }), book).button).toBe('#1a2a4a')
    expect(appearanceStyle(appearance({ ink: '#1a2a4a' }), book)).toEqual({ '--c-ink': '#1a2a4a' })
    // Kept once chosen, whatever the ink.
    expect(appearanceStyle(appearance({ ink: '#1a2a4a', button: book.colours.ink }), book)).toMatchObject({ '--c-button': book.colours.ink, '--button-text': 'var(--c-poplin)' })
    expect(appearanceStyle(appearance({ button: '#1A6047' }), book)).toEqual({ '--c-button': '#1a6047', '--button-text': 'var(--c-poplin)', '--button-hover': 'color-mix(in srgb, var(--c-button) 85%, var(--c-ink))' })
    expect(appearanceStyle(appearance({ button: '#f2c14e' }), book)).toMatchObject({ '--button-text': 'var(--c-ink)', '--button-hover': 'color-mix(in srgb, var(--c-button) 85%, var(--c-poplin))' })
    expect(appearanceProblems(appearance({ button: '#f2c14e' }), book)).toEqual({})
    // The ink's buttons take the footer's colour under the pointer: not a light one, on which their words cannot be read.
    const lightFooter = { 'madras-green-deep': '#e1e5e2', 'inv-text': '#121816', 'inv-body': '#121816', 'inv-muted': '#48514d', 'inv-small': '#48514d', 'inv-line': '#737c77', sprig: '#1a6047' }
    expect(appearanceProblems(appearance(lightFooter), book)).toEqual({})
    expect(appearanceStyle(appearance(lightFooter), book)['--button-hover']).toBe('color-mix(in srgb, var(--c-button) 85%, var(--c-poplin))')
    // Ink and panels both too close to one mid tone: refused beside the buttons.
    expect(appearanceProblems(appearance({ button: '#7a8f86', ink: '#3a4a44' }), book)['colours.button']).toMatch(/^Text on filled buttons is too faint to read/)
  })

  it('refuses a palette with a Sale label nobody can read, or a drawing nobody can see', () => {
    expect(appearanceProblems(appearance({ sky: '#b3c7dd', 'bengal-red': '#c8102e' }), book)).toEqual({
      'colours.sky': 'Sale labels are too faint to read. Contrast: 3.3 to 1 (minimum 4.5 to 1).',
      'colours.bengal-red': 'Sale labels are too faint to read. Contrast: 3.3 to 1 (minimum 4.5 to 1).',
    })
    expect(appearanceProblems(appearance({ 'marker-paper': '#1c2a24' }), book)['colours.marker-paper']).toMatch(/^Measurement drawings are too faint to see/)
  })

  it('refuses a filled button that disappears into the page or a panel, and keeps every colour that stands out', () => {
    // The page's own colour, the panels', and pale greys and greens like them: their words read well, their shape is gone.
    for (const button of [book.colours.oxford, book.colours.poplin, book.colours.sky, '#c8ccc9', '#fff3b0', '#b8e0c8']) {
      const problems = appearanceProblems(appearance({ button }), book)
      expect(Object.keys(problems), button).toEqual(['colours.button'])
      expect(problems['colours.button'], button).toMatch(/^Filled buttons on (the page background|panels and side drawers) are hard to see, because the two colours are too close\.$/)
    }
    // As light as that grey, and seen at once: yellow, orange, the sprig green, a clear blue; and the dark ones.
    for (const button of ['#f2c14e', '#ffd400', '#ff9900', book.colours.sprig, '#a9cbe8', '#a3261f', book.colours.ink]) expect(appearanceProblems(appearance({ button }), book), button).toEqual({})
    expect(colourDifference('#000000', '#ffffff')).toBeCloseTo(1, 5)
    expect(colourDifference('#eef0ee', '#eef0ee')).toBe(0)
    // Said beside the page's colour when that is what was changed.
    expect(Object.keys(appearanceProblems(appearance({ oxford: '#2a2f2d' }), book))).toContain('colours.oxford')
  })

  it('checks the text and the borders drawn on dark backgrounds and on panels', () => {
    expect(appearanceProblems(appearance({ 'inv-body': '#3f5f52' }), book)['colours.inv-body']).toMatch(/^Text in the footer and on dark backgrounds is too faint to read/)
    expect(appearanceProblems(appearance({ 'inv-line': '#1c4a38' }), book)['colours.inv-line']).toMatch(/^Borders of fields in the footer are too faint to see/)
    expect(appearanceProblems(appearance({ 'oxford-deep': '#7d8581' }), book)['colours.oxford-deep']).toMatch(/^(Text|Secondary text) on (labels and badges|shaded panels) is too faint to read/)
  })

  it('reads a colour’s code typed with or without its #', () => {
    expect(colourCode('#1a6047')).toBe('#1a6047')
    expect(colourCode(' 1A6047 ')).toBe('#1a6047')
    for (const text of ['', '#1a6', '1a604', 'green!', '##1a6047']) expect(colourCode(text), text).toBeNull()
  })

  it('gives the browser bar the page background', () => {
    expect(themeColourOf(appearance(), book)).toBe(store.themeColor.toLowerCase())
    expect(themeColourOf(appearance({ oxford: '#f4f1ea' }), book)).toBe('#f4f1ea')
    expect(paletteOf(appearance({ oxford: '#F4F1EA' }), book).oxford).toBe('#f4f1ea')
  })
})

describe('the house typeface', () => {
  it('is Albert Sans or one of the four serifs of the Reskin board, each loaded by next/font, only the face in use preloaded', () => {
    expect(HOUSE_FACES.map((face) => face.label)).toEqual(['Albert Sans', 'Baskervville', 'Brygada 1918', 'Bona Nova', 'Castoro'])
    expect(STARTING_HOUSE_FACE).toBe('albert-sans')
    expect(appearanceSettingsSchema.safeParse(appearance({}, { houseFace: 'garamond' as never })).error?.issues[0]?.message).toBe('Choose a heading font.')
    const starting = readFileSync(join(root, 'src', 'theme', 'fonts.ts'), 'utf8')
    const others = readFileSync(join(root, 'src', 'theme', 'house-faces.ts'), 'utf8')
    expect(starting).toContain('Albert_Sans(')
    for (const name of ['Baskervville(', 'Brygada_1918(', 'Bona_Nova(', 'Castoro(']) expect(others).toContain(name)
    // The starting face is preloaded; the four others never are.
    expect(starting).not.toContain('preload: false')
    expect(others.match(/preload: false/g)).toHaveLength(4)
    for (const face of HOUSE_FACES) expect(`${starting}${others}`).toContain(`variable: '${houseFaceVariable(face.key)}'`)
  })

  it('loads the other faces after the shop’s own stylesheets, so none of those changes its place in the order', () => {
    const layout = readFileSync(join(root, 'src', 'app', 'layout.tsx'), 'utf8')
    const at = (text: string) => layout.indexOf(text)
    expect(at("import { houseFont, shopFont } from '@/theme/fonts'")).toBeGreaterThan(-1)
    expect(at("import './globals.css'")).toBeGreaterThan(at("import { houseFont, shopFont } from '@/theme/fonts'"))
    expect(at("from '@/theme/house-faces'")).toBeGreaterThan(at("import './globals.css'"))
    expect(at("from '@/theme/italics'")).toBeGreaterThan(at("import './globals.css'"))
  })

  it('lets a page fetch the italics where it meets the first italic word, not at once', () => {
    const source = (file: string) => readFileSync(join(root, 'src', 'theme', file), 'utf8')
    const [starting, italics] = [source('fonts.ts'), source('italics.ts')]
    for (const face of ['Albert_Sans(', 'Schibsted_Grotesk(']) for (const file of [starting, italics]) expect(file).toContain(face)
    expect(starting).not.toContain("'italic'")
    expect(italics.match(/style: 'italic'/g)).toHaveLength(2)
    expect(italics.match(/preload: false/g)).toHaveLength(2)
  })

  it('keeps tokens.css drawing every house heading through one variable the root layout can point elsewhere', () => {
    expect(tokens).toMatch(/--font-house-face: var\(--font-house\);/)
    expect(tokens).toMatch(/--font-house-stack: var\(--font-house-face\)/)
    // The office (and a staff preview) work the tokens out again on their own frame.
    expect(tokens).toMatch(/:root,\s*\[data-palette\]\s*\{/)
  })
})

/* ───────────────────────── Newsletter ───────────────────────── */

describe('the newsletter list as a CSV file', () => {
  it('makes cells that a spreadsheet would read as a formula safe', () => {
    expect(csvCell('=HYPERLINK("http://x.example","Click")')).toBe(`"'=HYPERLINK(""http://x.example"",""Click"")"`)
    expect(csvCell('+91 98200 00000')).toBe("'+91 98200 00000")
    expect(csvCell('-2+3')).toBe("'-2+3")
    // An amount below zero is a number, so that a spreadsheet adds it up.
    expect(csvCell('-250.00')).toBe('-250.00')
    expect(csvCell(-3)).toBe('-3')
    expect(csvCell('-250.00=1')).toBe("'-250.00=1")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('\t=1')).toBe("'\t=1")
    expect(csvCell('meera@example.in')).toBe('meera@example.in')
    expect(csvCell('Iyer, Meera')).toBe('"Iyer, Meera"')
    expect(csvCell(null)).toBe('')
    expect(csvCell(42)).toBe('42')
    // A spreadsheet drops the noughts a number begins with, and rounds one of more than 15 figures.
    expect(csvCell('00012345678901')).toBe('"=""00012345678901"""')
    expect(csvCell('7741000000000001')).toBe('"=""7741000000000001"""')
    expect(csvCell('774100000000001')).toBe('774100000000001')
    expect(csvCell('9820041873')).toBe('9820041873')
    expect(csvCell('0')).toBe('0')
  })

  it('lists each subscriber with the day they signed up in India and where, in lines a spreadsheet expects', () => {
    const file = subscribersCsv([
      { email: 'meera@example.in', consentAt: new Date('2026-10-31T20:00:00Z'), source: 'footer', unsubscribedAt: null, unsubscribeUrl: 'https://shop.example.in/unsubscribe/a.b' },
      { email: '=cmd@example.in', consentAt: new Date('2026-10-01T05:00:00Z'), source: 'checkout', unsubscribedAt: new Date('2026-10-20T05:00:00Z'), unsubscribeUrl: 'https://shop.example.in/unsubscribe/c.d' },
    ])
    expect(file.split('\r\n')).toEqual([
      'Email address,Signed up,Source,Unsubscribed,Unsubscribe link',
      'meera@example.in,2026-11-01,Footer,,https://shop.example.in/unsubscribe/a.b',
      "'=cmd@example.in,2026-10-01,Checkout,2026-10-20,https://shop.example.in/unsubscribe/c.d",
      '',
    ])
    expect(csvFile([['a', 'b']])).toBe('a,b\r\n')
    expect(subscribersFileName(new Date('2026-11-01T20:00:00Z'))).toBe('newsletter-subscribers-2026-11-02.csv')
  })

  it('says where people signed up in words, and keeps no removed address in the audit log', () => {
    expect(subscriberSource('account')).toBe('Account')
    expect(subscriberSource('event')).toBe('Event')
    expect(maskedEmail('priya.nair@example.in')).toBe('pr•••@example.in')
  })
})
