import { describe, expect, it } from 'vitest'
import { labelFits, type LabelWords } from '@/lib/label-fit'

/*
 * Whether an address label holds its words at the usual size (src/lib/label-fit.ts). The count of
 * lines was compared with 4,500 labels measured in the browser on both label sizes, of random
 * lengths up to the most the shop accepts: none was cut off.
 */

const label = (words: Partial<LabelWords> = {}): LabelWords => ({
  name: 'Ananya Rao',
  address: ['Flat 402, Sea Breeze Apartments', '14 Carter Road, Bandra West', 'Mobile +91 98200 41873'],
  town: 'Mumbai, Maharashtra 400050',
  collect: 'Prepaid. Do not collect cash.',
  instructions: null,
  facts: ['Order SF-0419', '2 items', 'Delhivery, AWB 1234567890'],
  from: ['Stitchford', 'Stitchford Clothing Private Limited, 14 Rampart Row, Kala Ghoda, Mumbai, Maharashtra 400001. Telephone +91 22 6900 0418.'],
  ...words,
})
const capitals = (words: LabelWords): LabelWords => ({ ...words, name: words.name.toUpperCase(), address: words.address.map((line) => line.toUpperCase()), instructions: words.instructions?.toUpperCase() ?? null })

describe('an address label', () => {
  const business = label({
    name: 'Lakshmi Narasimha Enterprises c/o Venkateswara Rao',
    address: ['Shop no 14, Sri Sai Complex, Main Bazaar Road', 'Beside Vijaya Bank, Gandhi Chowk', 'Mobile +91 97000 00014'],
    town: 'Guntur, Andhra Pradesh 522001',
    instructions: 'Delivery instructions: Call on this number before delivery. Shop opens 10 am.',
    facts: ['Order SF-0419', '2 items'],
  })

  it('prints at the usual size with an ordinary address, also in capitals and with instructions', () => {
    expect(labelFits(label())).toBe(true)
    expect(labelFits(capitals(label()))).toBe(true)
    expect(labelFits(business)).toBe(true)
  })

  it('prints smaller where capitals make a full label take more lines than it has', () => {
    // Not a letter more than the one above: capitals are wider.
    expect(labelFits(capitals(business))).toBe(false)
  })

  it('counts everything on the label: a landmark, a long courier, a long name and words without a space', () => {
    expect(labelFits({ ...business, address: ['Shop no 14, Sri Sai Complex, Main Bazaar Road', 'Beside Vijaya Bank, Gandhi Chowk', 'Landmark: Opposite the municipal office', 'Mobile +91 97000 00014'] })).toBe(false)
    expect(labelFits({ ...business, facts: ['Order SF-0419', '2 items', 'Express', 'Delhivery Surface Express, AWB 1234567890123456789012345'] })).toBe(false)
    expect(labelFits(label({ name: 'W'.repeat(80), address: ['W'.repeat(120), 'W'.repeat(120)] }))).toBe(false)
  })

  it('counts a figure 1 as wide as every other: tracking and telephone numbers are set in columns', () => {
    // By the width of its letters alone the courier's line would fit beside the number of items, and the last line would print in the margin.
    const facts = (awb: string) => ({ ...business, instructions: 'Delivery instructions: Call before delivery.', facts: ['Order SF-1111', '11 items', `Delhivery Surface, AWB ${awb}`] })
    expect(labelFits(facts('1'.repeat(26)))).toBe(labelFits(facts('8'.repeat(26))))
    expect(labelFits(label({ address: ['14 Carter Road', 'Mobile +91 98200 41111'], town: 'Mumbai, Maharashtra 411111' }))).toBe(true)
  })

  it('counts words of another script as well, whose marks take no room of their own', () => {
    expect(labelFits(label({ name: 'अनन्या राव', address: ['फ्लैट ४०२, सी ब्रीज़ अपार्टमेंट्स', '१४ कार्टर रोड, बांद्रा पश्चिम', 'Mobile +91 98200 41873'] }))).toBe(true)
  })
})
