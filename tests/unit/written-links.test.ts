import { describe, expect, it } from 'vitest'
import { detailsFieldName, detailsFromForm, newProductSchema, productDetailsSchema } from '@/lib/admin-products'
import { NO_LINKS, whereWrittenAsLink, writtenAsLink } from '@/lib/written-links'

/*
 * A link written as on a page, "[size guide](/help/size-guide)", in words the shop shows as they are typed: customers
 * read its brackets and its address. The checks of a page's own words are tests/unit/site-cfound.test.ts, a message's
 * tests/unit/message-wording.test.ts and a setting's tests/integration/site-csettings.test.ts.
 */

const LINKED = 'See the [size guide](/help/size-guide) for your size.'

describe('a link written in square brackets', () => {
  it('is found whole, and unfinished as it is being typed', () => {
    for (const text of [LINKED, '[Care](https://www.stitchford.com/help/care)', 'Write to [us](mailto:care@stitchford.com)', '[size guide]()', '[size guide](/help/size', 'size guide](/help/size-guide)']) expect(writtenAsLink(text), text).toBe(true)
  })

  it('is not made of brackets that customers may read as they are, or of an address on its own', () => {
    for (const text of ['', 'Size 40 (M)', 'Chest [laid flat] (cm)', 'https://www.stitchford.com/help/care', 'Wash at 30 °C [gentle cycle]', 'Collar (see photograph 2)']) expect(writtenAsLink(text), text).toBe(false)
  })

  it('is named by its place, however deep it stands in a value', () => {
    const value = { summary: LINKED, facts: [{ label: 'Collar', text: 'Spread' }, { label: 'Cuffs', text: LINKED }], lines: ['Plain', LINKED], price: 899_00, off: false, none: null, left: undefined }
    expect(whereWrittenAsLink(value)).toEqual([['summary'], ['facts', 1, 'text'], ['lines', 1]])
    expect(whereWrittenAsLink(LINKED)).toEqual([[]])
    expect(whereWrittenAsLink({ summary: 'Plain' })).toEqual([])
  })
})

describe('a product’s words with such a link', () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData()
    for (const [name, value] of Object.entries({ name: 'The Camp Shirt', categoryId: '1', sizeSystem: 'shirt', gstKind: 'apparel', ...fields })) data.append(name, value)
    return data
  }
  const problems = (fields: Record<string, string>) => {
    const raw = detailsFromForm(form(fields))
    const parsed = productDetailsSchema.safeParse(raw)
    return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((issue) => [detailsFieldName(issue.path, raw), issue.message]))
  }

  it('are refused beside the very field of the form that holds it', () => {
    const words = { fabricLine: LINKED, summary: LINKED, description: `One paragraph.\n\n${LINKED}`, features: `Mother-of-pearl buttons\n${LINKED}`, fit: LINKED, guideNote: LINKED, careNote: LINKED, 'facts.0.label': 'Collar', 'facts.0.text': LINKED, shareDescription: LINKED }
    expect(problems(words)).toEqual(Object.fromEntries(['fabricLine', 'summary', 'description', 'features', 'fit', 'guideNote', 'careNote', 'facts.0.text', 'shareDescription'].map((field) => [field, NO_LINKS])))
    // The words of a ticked care symbol, and the name of a measurement: each in its own row.
    expect(problems({ 'care.wash-30': 'on', 'care.line-dry-shade': 'on', 'careLabel.line-dry-shade': '[Dry](/help/care) in the shade' })).toEqual({ 'careLabel.line-dry-shade': NO_LINKS })
    expect(problems({ 'measurements.0.label': 'Chest', 'measurements.0.point': 'A', 'measurements.0.size.M': '55', 'measurements.1.label': '[Length](/a)', 'measurements.1.point': 'B', 'measurements.1.size.M': '70' })).toEqual({ 'measurements.1.label': NO_LINKS })
    expect(problems({ summary: 'A camp shirt (short sleeves) in cotton poplin.' })).toEqual({})
  })

  it('are refused in what a category gives its new products too', () => {
    const starts = (careNote: string) => newProductSchema.safeParse({ hsn: '', gstKind: 'apparel', gstRate: '', sizeSystem: 'shirt', fabricId: '', countryOfOrigin: 'India', care: [], careNote })
    expect(starts(LINKED).error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([['careNote', NO_LINKS]])
    expect(starts('Wash dark colours separately.').data?.careNote).toBe('Wash dark colours separately.')
  })
})
