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
  colourName,
  contrastReport,
  dyeBookFrom,
  houseFaceVariable,
  paletteOf,
  rolesOf,
  ROLE_WORDS,
  startingAppearance,
  themeColourOf,
} from '@/lib/site/appearance'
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
  menusWithout,
  menuWithCategory,
  newCategorySchema,
  otherFabricsForm,
  suggestedCategoryAddress,
  swatchAlt,
} from '@/lib/site/catalogue'
import { CONTRAST_PAIRS, contrastMessage, ratioWords } from '@/lib/site/contrast'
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
  it('accept the starting charts, and turn them into the size guide page’s tables as before', () => {
    expect(problems(sizeCharts)).toEqual({})
    const table = sizeChartTable(charts(), 'women')
    expect(table.head).toEqual(['Size', 'UK and India', 'EU', 'Bust', 'Waist', 'Hip'])
    expect(table.rows[2]).toEqual(['M', '10', '38', '88', '70', '95'])
    expect(sizeChartTable(charts(), 'menKnitwear').rows[0]).toEqual(['S', '36–38', '91–97'])
  })

  it('say in plain words what is out of order, on the cell that shows it', () => {
    const smaller = charts()
    smaller.women[2]!.bust = 84
    expect(problems(smaller)).toEqual({ 'women.2.bust': 'Bust for size M must be larger than for size S.' })

    const same = charts()
    same.menCoats[1]!.chestCm = same.menCoats[0]!.chestCm
    expect(problems(same)['menCoats.1.chestCm']).toBe('Chest in centimetres for size 38 must be larger than for size 36.')

    const twice = charts()
    twice.women[1]!.size = 'XS'
    expect(problems(twice)['women.1.size']).toBe('Size XS is in the chart twice. Give each size its own name.')
  })

  it('check ranges run from the smaller measurement to the larger, and start higher than the size before', () => {
    const backwards = charts()
    backwards.menKnitwear[1]!.chestIn = [40, 38]
    expect(problems(backwards)['menKnitwear.1.chestIn.1']).toBe('The chest for size M must run from the smaller measurement to the larger.')

    const overlap = charts()
    overlap.menKnitwear[2]!.chestIn = [37, 42]
    expect(problems(overlap)['menKnitwear.2.chestIn.0']).toBe('The chest for size L must start higher than for size M.')
  })

  it('refuse words where numbers go, whole numbers where they must be whole, and empty charts', () => {
    const cells = chartsToCells(charts())
    cells.rows.women[0]!.bust = 'eighty'
    cells.rows.gloves[0]!.aroundCm = '17.5'
    const out = problems(cellsToCharts(cells))
    expect(out['women.0.bust']).toBe('Enter the bust as a number.')
    expect(out['gloves.0.aroundCm']).toBe('Enter the measurement in centimetres as a whole number.')

    const empty = { ...charts(), gloves: [] }
    expect(problems(empty).gloves).toBe('Keep at least one size in the glove chart.')
  })

  it('keep the cells as typed in the editor and turn them back into the charts exactly', () => {
    const cells = chartsToCells(charts())
    expect(cells.rows.menKnitwear[0]).toEqual({ size: 'S', 'chestIn.0': '36', 'chestIn.1': '38' })
    expect(cells.extra.women).toEqual([])
    expect(cellsToCharts(cells)).toEqual(sizeCharts)
    expect(numberOrText(' 7½ ')).toBe(7.5)
    expect(numberOrText('38,5')).toBe(38.5)
    expect(numberOrText('about 40')).toBe('about 40')
    for (const chart of CHART_DEFINITIONS) expect(Object.keys(blankRow(chart))).toEqual(chart.columns.map((c) => c.key))
  })

  it('take measurements of the shop’s own: named once, a number for every size, shown after the chart’s columns', () => {
    let editor = addMeasurement(chartsToCells(charts()), 'menCoats')
    editor = { ...editor, extra: { ...editor.extra, menCoats: [{ label: 'Sleeve', unit: 'cm' }] } }
    expect(editorColumns(CHART_DEFINITIONS[1]!, editor.extra.menCoats).at(-1)).toEqual({ key: 'more.0', label: 'Sleeve (cm)', long: 'Sleeve in centimetres', kind: 'number' })
    // Every size needs its number, as typed.
    expect(problems(cellsToCharts(editor))['menCoats.0.more.0']).toBe('Enter a number, for example 81 or 81.5.')
    editor = { ...editor, rows: { ...editor.rows, menCoats: editor.rows.menCoats.map((row, i) => ({ ...row, 'more.0': String(62 + i) })) } }
    const stored = cellsToCharts(editor) as SizeCharts
    expect(problems(stored)).toEqual({})
    expect(stored.extra).toEqual({ menCoats: [{ label: 'Sleeve', unit: 'cm' }] })
    expect(stored.menCoats[1]!.more).toEqual([63])
    // The size guide page names the unit beside it; the women's chart gives it in the table's unit.
    const coats = sizeChartTable(stored, 'menCoats')
    expect(coats.head.at(-1)).toBe('Sleeve (cm)')
    expect(coats.rows[1]).toEqual(['38', '38', '97', '48', '63'])
    expect(coats.numeric?.at(-1)).toBe(true)
    // The drawer adds it to the body measurements, in the unit chosen.
    const drawer = sizeGuideTable({ system: 'men-chest', sizes: ['38'], unit: 'in', charts: stored })!
    expect(drawer.columns.map((c) => c.label)).toEqual(['Size', 'EU', 'Your chest', 'Sleeve'])
    expect(drawer.rows[0]!.cells).toEqual(['38', '48', '38', '25'])
    // Back into the editor as they were.
    expect(chartsToCells(stored).rows.menCoats[1]!['more.0']).toBe('63')

    const women = { ...charts(), extra: { women: [{ label: 'Inside leg', unit: 'cm' as const }] }, women: charts().women.map((row) => ({ ...row, more: [78] })) }
    expect(sizeChartTable(women, 'women', 'in').head.at(-1)).toBe('Inside leg')
    expect((sizeChartTable(women, 'women', 'in').rows[0] as string[]).at(-1)).toBe('30.5')
    expect((sizeChartTable(women, 'women').rows[0] as string[]).at(-1)).toBe('78')
  })

  it('refuse a measurement named twice, after one of the chart’s own columns, without a name or too large', () => {
    const base = charts()
    const twice = { ...base, extra: { gloves: [{ label: 'Length', unit: 'cm' as const }, { label: 'length', unit: 'in' as const }] }, gloves: base.gloves.map((row) => ({ ...row, more: [20, 8] })) }
    expect(problems(twice)['extra.gloves.1.label']).toBe('length is in this chart twice. Give each measurement its own name.')
    const own = { ...base, extra: { women: [{ label: 'Bust', unit: 'cm' as const }] }, women: base.women.map((row) => ({ ...row, more: [80] })) }
    expect(problems(own)['extra.women.0.label']).toBe('Bust is already a column of this chart. Choose another name.')
    const nameless = { ...base, extra: { women: [{ label: ' ', unit: 'cm' as const }] }, women: base.women.map((row) => ({ ...row, more: [80] })) }
    expect(problems(nameless)['extra.women.0.label']).toBe('Name the measurement, for example Inside leg.')
    const huge = { ...base, extra: { gloves: [{ label: 'Length', unit: 'in' as const }] }, gloves: base.gloves.map((row) => ({ ...row, more: [400] })) }
    expect(problems(huge)['gloves.0.more.0']).toBe('Enter length for size 7 of 120 in at most.')
    const four = { ...base, extra: { gloves: ['A', 'B', 'C', 'D'].map((label) => ({ label, unit: 'cm' as const })) } }
    expect(problems(four)['extra.gloves']).toBe('Add 3 measurements at most to a chart.')
  })

  it('remove a measurement with its cells, the later ones moving up, and put it back with Undo', () => {
    let editor = addMeasurement(addMeasurement(chartsToCells(charts()), 'gloves'), 'gloves')
    editor = { ...editor, extra: { ...editor.extra, gloves: [{ label: 'Length', unit: 'cm' }, { label: 'Palm', unit: 'in' }] } }
    editor = { ...editor, rows: { ...editor.rows, gloves: editor.rows.gloves.map((row, i) => ({ ...row, 'more.0': String(20 + i), 'more.1': String(3 + i) })) } }
    const removed = removeMeasurement(editor, 'gloves', 0)
    expect(removed.extra.gloves).toEqual([{ label: 'Palm', unit: 'in' }])
    expect(removed.rows.gloves[1]).toMatchObject({ 'more.0': '4' })
    expect(removed.rows.gloves[1]!['more.1']).toBeUndefined()
    const back = restoreMeasurement(removed, 'gloves', 0, { label: 'Length', unit: 'cm' }, editor.rows.gloves.map((row) => row['more.0']!))
    expect(back).toEqual(editor)
    expect(addMeasurement(addMeasurement(back, 'gloves'), 'gloves').extra.gloves).toHaveLength(3)
  })

  it('feed the size guide on product pages: the lines under the size buttons, the table and the size finder follow an edited chart', () => {
    const edited = charts()
    edited.women[2] = { ...edited.women[2]!, uk: 11, eu: 39, bust: 89 }
    expect(conversionLine('women-letter', 'M', edited)).toBe('M is UK 11 and EU 39.')
    expect(conversionLine('women-letter', 'M')).toBe('M is UK 10 and EU 38.')
    expect(sizeRangeLine('women-letter', ['XS', 'M'], edited)).toBe('Sizes XS to M are UK 6 to 11 and EU 34 to 39.')
    expect(usualSizeOptions('women-letter', ['M'], edited)).toEqual([{ size: 'M', note: 'UK 11' }])
    const table = sizeGuideTable({ system: 'women-letter', sizes: ['M'], unit: 'cm', charts: edited })
    expect(table?.rows[0]?.cells).toContain('89')
    expect(STARTING_BODY_CHARTS.women[2]!.bust).toBe(88)
  })
})

/* ───────────────────────── Categories ───────────────────────── */

describe('a category’s address', () => {
  it('is worked out from the name', () => {
    expect(suggestedCategoryAddress('Evening wear')).toBe('evening-wear')
    expect(suggestedCategoryAddress('Coats & jackets')).toBe('coats-and-jackets')
    expect(suggestedCategoryAddress('A'.repeat(60)).length).toBeLessThanOrEqual(40)
  })

  it('is refused in plain words: its form, New in and Sale, and an address the side already has', () => {
    expect(categoryAddressProblem('evening-wear', 'women', ['coats-jackets'])).toBeNull()
    expect(categoryAddressProblem('', 'women', [])).toBe('Enter the address.')
    expect(categoryAddressProblem('e', 'women', [])).toBe('Make the address at least 2 characters long.')
    expect(categoryAddressProblem('Evening_Wear', 'women', [])).toBe('Write the address in lower-case letters, numbers and hyphens, for example evening-wear.')
    expect(categoryAddressProblem('-evening', 'women', [])).toMatch(/^Write the address/)
    expect(categoryAddressProblem('x'.repeat(41), 'women', [])).toBe('Keep the address to 40 characters.')
    expect(categoryAddressProblem('new-in', 'women', [])).toBe('/women/new-in is the address of New in, which every side has. Choose another address.')
    expect(categoryAddressProblem('sale', 'men', [])).toBe('/men/sale is the address of Sale, which every side has. Choose another address.')
    expect(categoryAddressProblem('knitwear', 'men', ['knitwear'])).toBe('Men already has a category at /men/knitwear.')
    // The same address on the other side is free: /women/knitwear and /men/knitwear are two collections.
    expect(categoryAddressProblem('knitwear', 'women', [])).toBeNull()
    expect(categoryPath('women', 'knitwear')).toBe('/women/knitwear')
    expect(categoryPath('unisex', 'accessories')).toBeNull()
  })

  it('and its words are checked: a name of 32 characters at most, a description on one line', () => {
    expect(newCategorySchema.safeParse({ side: 'women', name: 'Evening wear', slug: ' Evening-Wear ', description: '', addToMenu: true, hidden: false }).data).toMatchObject({ slug: 'evening-wear', description: null })
    expect(newCategorySchema.safeParse({ side: 'kids', name: 'Kids', slug: 'kids', description: '', addToMenu: false, hidden: false }).error?.issues[0]?.message).toBe('Choose Women or Men.')
    expect(categoryDetailsSchema.safeParse({ name: '', description: '' }).success).toBe(false)
    expect(categoryDetailsSchema.safeParse({ name: 'Evening wear', description: 'One line.\nTwo lines.' }).error?.issues[0]?.message).toBe('Keep the description on one line.')
    // An amount in the house serif (the collection's heading) is refused.
    expect(checkCopy(categoryFields({ name: 'Under ₹10,000', description: null }), { facts: NO_FACTS }).problems.map((p) => p.path)).toContain('name')
  })
})

describe('the menus and a category', () => {
  const women = startingSettings.menus.nav.women
  const categories = ['/women/coats-jackets', '/women/knitwear', '/women/dresses', '/women/tailoring', '/women/accessories']

  it('adds a new category’s link after the side’s last category link, once', () => {
    const items = menuWithCategory(women, { label: 'Evening wear', href: '/women/evening-wear' }, [...categories, '/women/evening-wear'])
    const at = items.findIndex((item) => item.href === '/women/evening-wear')
    const lastCategory = Math.max(...women.map((item, index) => (categories.includes(item.href) ? index : -1)))
    expect(at).toBe(lastCategory + 1)
    expect(items).toHaveLength(women.length + 1)
    expect(menuWithCategory(items, { label: 'Evening wear', href: '/women/evening-wear' }, categories)).toBe(items)
  })

  it('leaves a hidden category’s links out of every menu while the stored menus keep them', () => {
    const menus = structuredClone(startingSettings.menus)
    menus.footer.columns.push({ title: 'Knitwear', links: [{ label: 'Knitwear', href: '/women/knitwear' }] })
    menus.menuLinks.push({ label: 'Knitwear', href: '/women/knitwear?sort=new' })
    const shown = menusWithout(menus, new Set(['/women/knitwear']))
    const hrefs = JSON.stringify(shown)
    expect(hrefs).not.toContain('/women/knitwear')
    expect(shown.footer.columns.map((c) => c.title)).not.toContain('Knitwear')
    expect(shown.nav.men).toEqual(menus.nav.men)
    expect(JSON.stringify(menus)).toContain('/women/knitwear')
    expect(menusWithout(menus, new Set())).toBe(menus)
  })

  it('leaves a hidden category out of a product page’s breadcrumb, which would otherwise lead to “not found”', () => {
    const piece = { name: 'The Bias Slip', side: 'women' as const, category: { slug: 'dresses', name: 'Dresses' } }
    expect(productCrumbs({ ...piece, category: { ...piece.category, shown: true } })).toEqual(productCrumbs(piece))
    expect(productCrumbs(piece).map((crumb) => crumb.label)).toEqual(['Women', 'Dresses', 'The Bias Slip'])
    expect(productCrumbs({ ...piece, category: { ...piece.category, shown: false } })).toEqual([
      { label: 'Women', href: '/women' },
      { label: 'The Bias Slip', href: undefined },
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
  it('is checked with its swatch and its wording for one side, empty versions left out', () => {
    const parsed = fabricSchema.safeParse({ ...linen, oneSide: { usedFor: { women: '  ', men: 'Shirts' }, description: { women: '' } } })
    expect(parsed.success).toBe(true)
    expect(parsed.data?.oneSide).toEqual({ usedFor: { men: 'Shirts' } })
    const short = fabricSchema.safeParse({ ...linen, description: 'Linen.', swatch: { src: '', alt: '' } })
    const paths = short.error?.issues.map((i) => i.path.join('.'))
    expect(paths).toEqual(expect.arrayContaining(['description', 'swatch.src', 'swatch.alt']))
    expect(short.error?.issues.find((i) => i.path.join('.') === 'description')?.message).toBe('Describe the fabric in a sentence or two.')
  })

  it('reads in the wording for the sides open: as stored with both, the one-side words with one (SIDES.md §9)', () => {
    const fabric = { ...linen, oneSide: { usedFor: { men: 'Shirts' } } }
    expect(fabricWording(fabric, 'both')).toBe(fabric)
    expect(fabricWording(fabric, 'women').usedFor).toBe('Shirts and dresses')
    expect(fabricWording(fabric, 'men').usedFor).toBe('Shirts')
    expect(fabricWording({ ...fabric, usedFor: null }, 'men').usedFor).toBeNull()
  })

  it('has an address refused in plain words, and a swatch description that defaults as the shop always said', () => {
    expect(fabricAddressProblem('harris-tweed', ['loden'])).toBeNull()
    expect(fabricAddressProblem('loden', ['loden'])).toBe('There is already a fabric at /fabrics/loden.')
    expect(fabricAddressProblem('Harris Tweed', [])).toMatch(/^Write the address in lower-case letters/)
    expect(swatchAlt({ name: 'Loden' })).toBe('Loden, close up')
    expect(swatchAlt({ name: 'Loden', swatchAlt: 'Loden cloth, its brushed face close up' })).toBe('Loden cloth, its brushed face close up')
  })

  it('lays /fabrics out by count: five or more as built, three or four in equal columns, one or two beside the closing line', () => {
    expect(fabricIndexForm(5)).toEqual({ kind: 'auto' })
    expect(fabricIndexForm(8)).toEqual({ kind: 'auto' })
    expect(fabricIndexForm(4)).toEqual({ kind: 'columns', columns: 4 })
    expect(fabricIndexForm(3)).toEqual({ kind: 'columns', columns: 3 })
    expect(fabricIndexForm(2)).toEqual({ kind: 'beside' })
    expect(fabricIndexForm(1)).toEqual({ kind: 'beside' })
    // The starting five keep today's sizes exactly.
    expect(fabricIndexSizes({ kind: 'auto' })).toBe('(min-width: 1440px) 245px, (min-width: 1080px) 21vw, (min-width: 768px) 30vw, 46vw')
    expect(fabricIndexSizes({ kind: 'columns', columns: 3 })).toMatch(/^\(min-width: 1440px\) 421px/)
  })

  it('lays "Other fabrics" out in the short form for one to three, as built for four or more', () => {
    expect(otherFabricsForm(4)).toEqual({ kind: 'auto' })
    expect(otherFabricsForm(3)).toEqual({ kind: 'short', count: 3 })
    expect(otherFabricsForm(1)).toEqual({ kind: 'short', count: 1 })
    expect(otherFabricsForm(0)).toEqual({ kind: 'auto' })
  })
})

/* ───────────────────────── Appearance ───────────────────────── */

const appearance = (colours: AppearanceSettings['colours'] = {}, rest: Partial<AppearanceSettings> = {}): AppearanceSettings => ({ colours, houseFace: STARTING_HOUSE_FACE, wordmarkTracking: null, ...rest })

describe('the dye book', () => {
  it('is read from tokens.css: every named colour, the roles that use each, and the wordmark’s spacing', () => {
    expect(Object.keys(book.colours).sort()).toEqual([...NAMED_COLOURS].sort())
    expect(book.roles['--ink']).toBe('indigo')
    expect(book.roles['--ground']).toBe('chambray')
    expect(book.wordmarkTracking).toBe(0.34)
    expect(appearanceFromTokens(tokens).colours).toEqual(book.colours)
  })

  it('names each colour and says where it shows in the shop’s words, never a variable', () => {
    expect(colourName('chambray-deep')).toBe('Chambray deep')
    expect(colourName('inv-muted')).toBe('Muted text on dark')
    expect(rolesOf(book, 'indigo')).toEqual(expect.arrayContaining(['Text, icons and filled buttons']))
    expect(rolesOf(book, 'chambray')).toContain('Page background')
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
    const faint = appearance({ 'washed-indigo': '#9aa0b0' })
    const out = appearanceProblems(faint, book)
    expect(Object.keys(out)).toEqual(['colours.washed-indigo'])
    expect(out['colours.washed-indigo']).toMatch(/^Muted text on the page background is too faint to read: \d(\.\d)? to 1, it needs 4\.5 to 1\.$/)
    const report = contrastReport(faint, book).filter((pair) => !pair.ok)
    expect(report.map((pair) => pair.label)).toEqual(expect.arrayContaining(['Muted text on the page background', 'Muted text on panels and drawers']))
  })

  it('names the pair beside both colours when both were changed, and beside the colour in front when neither was', () => {
    const both = appearanceProblems(appearance({ indigo: '#8a8f99', chambray: '#c8ccd2' }), book)
    expect(both['colours.indigo']).toMatch(/^Text on the page background is too faint to read/)
    expect(both['colours.chambray']).toMatch(/too faint to read/)
  })

  it('says edges are too faint to see, plural labels with "are", and rounds the ratio down', () => {
    const edge = CONTRAST_PAIRS.find((pair) => pair.edge)!
    expect(contrastMessage({ pair: edge, ratio: 2.87 })).toBe('The edges of fields and size buttons on the page background are too faint to see: 2.8 to 1, they need 3 to 1.')
    const sale = CONTRAST_PAIRS.find((pair) => pair.label === 'Sale prices on the page background')!
    expect(contrastMessage({ pair: sale, ratio: 4.49 })).toBe('Sale prices on the page background are too faint to read: 4.4 to 1, they need 4.5 to 1.')
    expect(ratioWords(3)).toBe('3')
    expect(ratioWords(4.999)).toBe('4.9')
  })
})

describe('what the shop sets on <html>', () => {
  it('is nothing for the starting appearance, stored whole or left empty', () => {
    expect(appearanceStyle(appearance(), book)).toEqual({})
    expect(appearanceStyle(startingAppearance(book), book)).toEqual({})
    expect(appearanceStyle(appearanceFromTokens(tokens), book)).toEqual({})
    expect(appearanceStyle(appearance({ indigo: book.colours.indigo.toUpperCase() }), book)).toEqual({})
  })

  it('is each colour, face and spacing that differs, as custom properties', () => {
    expect(appearanceStyle(appearance({ madder: '#8a2b22' }, { houseFace: 'castoro', wordmarkTracking: 0.4 }), book)).toEqual({
      '--c-madder': '#8a2b22',
      '--font-house-face': 'var(--font-house-castoro)',
      '--tracking-wordmark': '0.4em',
    })
    expect(houseFaceVariable('baskervville')).toBe('--font-house')
    expect(houseFaceVariable('brygada-1918')).toBe('--font-house-brygada-1918')
  })

  it('gives the browser bar the page background', () => {
    expect(themeColourOf(appearance(), book)).toBe(store.themeColor.toLowerCase())
    expect(themeColourOf(appearance({ chambray: '#f4f1ea' }), book)).toBe('#f4f1ea')
    expect(paletteOf(appearance({ chambray: '#F4F1EA' }), book).chambray).toBe('#f4f1ea')
  })
})

describe('the house typeface', () => {
  it('is one of the four faces of the Reskin board, each loaded by next/font, only the face in use preloaded', () => {
    expect(HOUSE_FACES.map((face) => face.label)).toEqual(['Baskervville', 'Brygada 1918', 'Bona Nova', 'Castoro'])
    expect(appearanceSettingsSchema.safeParse(appearance({}, { houseFace: 'garamond' as never })).error?.issues[0]?.message).toBe('Choose one of the house typefaces.')
    const starting = readFileSync(join(root, 'src', 'theme', 'fonts.ts'), 'utf8')
    const others = readFileSync(join(root, 'src', 'theme', 'house-faces.ts'), 'utf8')
    expect(starting).toContain('Baskervville(')
    for (const name of ['Brygada_1918(', 'Bona_Nova(', 'Castoro(']) expect(others).toContain(name)
    // The starting face is preloaded as before; the three others never are.
    expect(starting).not.toContain('preload: false')
    expect(others.match(/preload: false/g)).toHaveLength(3)
    for (const face of HOUSE_FACES) expect(`${starting}${others}`).toContain(`variable: '${houseFaceVariable(face.key)}'`)
  })

  it('loads the other faces after the shop’s own stylesheets, so none of those changes its place in the order', () => {
    const layout = readFileSync(join(root, 'src', 'app', 'layout.tsx'), 'utf8')
    const at = (text: string) => layout.indexOf(text)
    expect(at("import { houseFont, shopFont } from '@/theme/fonts'")).toBeGreaterThan(-1)
    expect(at("import './globals.css'")).toBeGreaterThan(at("import { houseFont, shopFont } from '@/theme/fonts'"))
    expect(at("from '@/theme/house-faces'")).toBeGreaterThan(at("import './globals.css'"))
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
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('\t=1')).toBe("'\t=1")
    expect(csvCell('meera@example.in')).toBe('meera@example.in')
    expect(csvCell('Iyer, Meera')).toBe('"Iyer, Meera"')
    expect(csvCell(null)).toBe('')
    expect(csvCell(42)).toBe('42')
  })

  it('lists each subscriber with the day they signed up in India and where, in lines a spreadsheet expects', () => {
    const file = subscribersCsv([
      { email: 'meera@example.in', consentAt: new Date('2026-10-31T20:00:00Z'), source: 'footer', unsubscribedAt: null },
      { email: '=cmd@example.in', consentAt: new Date('2026-10-01T05:00:00Z'), source: 'checkout', unsubscribedAt: new Date('2026-10-20T05:00:00Z') },
    ])
    expect(file.split('\r\n')).toEqual([
      'Email address,Signed up,Where,Left',
      'meera@example.in,2026-11-01,The footer,',
      "'=cmd@example.in,2026-10-01,At checkout,2026-10-20",
      '',
    ])
    expect(csvFile([['a', 'b']])).toBe('a,b\r\n')
    expect(subscribersFileName(new Date('2026-11-01T20:00:00Z'))).toBe('newsletter-subscribers-2026-11-02.csv')
  })

  it('says where people signed up in words, and keeps no removed address in the audit log', () => {
    expect(subscriberSource('account')).toBe('Their account')
    expect(subscriberSource('event')).toBe('Event')
    expect(maskedEmail('priya.nair@example.in')).toBe('pr•••@example.in')
  })
})
