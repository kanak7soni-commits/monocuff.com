import { describe, expect, it } from 'vitest'
import { compositionProblem, fabricLines, fibreParts, fibresLine } from '@/lib/composition'
import { PRODUCTS } from '@/server/data/catalogue'

const read = (text: string) => fibresLine(fibreParts(text))

describe('fibreParts', () => {
  it('reads every part with its percentage, and leaves the other details out', () => {
    expect(fibreParts('55% linen, 45% cotton, 150 g per square metre')).toEqual([
      { percent: 55, fibre: 'linen' },
      { percent: 45, fibre: 'cotton' },
    ])
    expect(read('55% linen and 45% cotton, woven in Bhilwara, Rajasthan')).toBe('55% linen, 45% cotton')
    expect(read('100% cotton Oxford, woven in Ahmedabad, Gujarat, 140 g per square metre')).toBe('100% cotton Oxford')
  })

  it('reads the ways a composition is typed', () => {
    for (const text of ['98% cotton, 2% elastane', '98 % cotton / 2 % elastane', '98% cotton 2% elastane 140 gsm', '98% cotton + 2% elastane.', '98 per cent cotton with 2 percent elastane', 'Outer: 98% cotton & 2% elastane', 'cotton 98%, elastane 2%', 'cotton 98% elastane 2%', 'cotton: 98%, elastane: 2%', 'cotton - 98%, elastane - 2%', 'cotton (98%), elastane (2%)']) {
      expect(read(text), text).toBe('98% cotton, 2% elastane')
    }
    expect(read('97.5% cotton, 2.5% elastane')).toBe('97.5% cotton, 2.5% elastane')
    expect(read('100% cotton 140 g per square metre')).toBe('100% cotton')
    expect(read('100% cotton woven in Erode')).toBe('100% cotton')
    expect(read('100% yarn-dyed cotton')).toBe('100% yarn-dyed cotton')
  })

  it('keeps both fibres of one percentage', () => {
    expect(read('100% linen and cotton, 140 g per square metre')).toBe('100% linen and cotton')
    expect(read('100% linen and cotton 140 gsm')).toBe('100% linen and cotton')
    expect(read('100% cotton & linen')).toBe('100% cotton & linen')
    expect(read('100% cotton and soft to the touch')).toBe('100% cotton')
    expect(read('55% linen and 45% cotton')).toBe('55% linen, 45% cotton')
  })

  it('leaves out a percentage that is not of a fibre, and finds none in words', () => {
    expect(read('100% cotton, up to 3% shrinkage')).toBe('100% cotton')
    expect(read('100% cotton, shrinkage below 3%')).toBe('100% cotton')
    expect(read('100% cotton, of which 50% is recycled')).toBe('100% cotton')
    expect(read('Cotton Oxford, 100% handwoven in Erode')).toBe('')
    expect(read('100% cotton, 20% softer than cotton poplin, dyed with 20% less water')).toBe('100% cotton')
    expect(read('100% cotton, 5% variation in weight, 100% breathable')).toBe('100% cotton')
    expect(read('Oxford, weight may vary by up to 5%')).toBe('')
    expect(fibreParts('Soft Oxford, woven in Ahmedabad, 140 g per square metre')).toEqual([])
    expect(fibreParts('')).toEqual([])
  })
})

describe('compositionProblem', () => {
  const problem = (composition: string, outer?: string) => compositionProblem({ composition, outer })

  it('accepts Fabric details that states the composition, in fuller or plainer words', () => {
    expect(problem('100% cotton, 140 g per square metre', '100% cotton Oxford, woven in Ahmedabad, Gujarat')).toBeNull()
    expect(problem('100% cotton', '100% organic cotton')).toBeNull()
    expect(problem('100% organic cotton', '100% cotton Oxford')).toBeNull()
    expect(problem('55% linen, 45% cotton', '45% cotton and 55% linen, woven in Bhilwara')).toBeNull()
    expect(problem('98% cotton, 2% elastane', '98% Supima cotton poplin, 2% Lycra')).toBeNull()
    expect(problem('50% cotton, 50% modal', '50% modal, 50% cotton jersey')).toBeNull()
    expect(problem('100% kapok', '100% soft kapok')).toBeNull()
    expect(problem('100% viscose', '100% bamboo viscose twill')).toBeNull()
    expect(problem('100% cotton', '100% silk-touch cotton')).toBeNull()
    expect(problem('65% polyester, 35% cotton', '65% poly, 35% cotton')).toBeNull()
    expect(problem('Cotton: 98%, Elastane: 2%', '98% cotton poplin, 2% elastane')).toBeNull()
  })

  it('names both when they do not agree', () => {
    expect(problem('98% cotton, 2% elastane, 140 g per square metre', '100% cotton, woven in Ahmedabad')).toBe('Fabric details says 100% cotton, but Composition says 98% cotton, 2% elastane. Please correct one of them.')
    // A part missing or added, another fibre, the numbers the other way round.
    expect(problem('98% cotton, 2% elastane', '98% cotton Oxford')).toContain('says 98% cotton Oxford, but')
    expect(problem('100% cotton', '100% cotton, 2% elastane')).not.toBeNull()
    expect(problem('100% linen', '100% cotton')).not.toBeNull()
    expect(problem('100% recycled polyester', '100% recycled cotton')).not.toBeNull()
    expect(problem('55% linen, 45% cotton', '55% cotton, 45% linen')).not.toBeNull()
    expect(problem('100% kapok', '100% cotton')).not.toBeNull()
    // Another fibre in the same part.
    expect(problem('100% cotton', '100% cotton-linen blend, woven in Bhilwara')).toBe('Fabric details says 100% cotton-linen blend, but Composition says 100% cotton. Please correct one of them.')
    expect(problem('100% cotton', '100% cotton and linen')).not.toBeNull()
    expect(problem('Pure cotton', '100% cotton Oxford')).toBe('Fabric details says 100% cotton Oxford, but Composition does not give any percentages. Please correct one of them.')
  })

  it('compares fibres only: another percentage about the fabric stops no save', () => {
    for (const said of ['dyed with 20% less water', '30% lighter than flannel', 'wrinkle resistant for up to 50% less ironing', 'up to 5% variation in weight', 'weight may vary by up to 5%', '100% breathable', '50% UV protection', '100% natural dyes', 'packed in 100% recycled paper']) {
      expect(problem('100% cotton', `100% cotton Oxford, ${said}`), said).toBeNull()
      expect(problem('100% cotton', `Oxford, ${said}`), said).toBeNull()
      expect(problem('98% cotton, 2% elastane', `100% cotton, ${said}`), said).toBe('Fabric details says 100% cotton, but Composition says 98% cotton, 2% elastane. Please correct one of them.')
    }
  })

  it('compares every fibre, and one the list does not have where Composition names it', () => {
    expect(problem('100% cotton', '100% kapok')).toBe('Fabric details says 100% kapok, but Composition says 100% cotton. Please correct one of them.')
    expect(problem('100% leather', '100% polyurethane')).not.toBeNull()
    expect(problem('95% cotton, 5% soya', '95% cotton, 5% soft soya')).toBeNull()
    expect(problem('95% cotton, 5% soya', '90% cotton, 10% soya')).toBe('Fabric details says 90% cotton, 10% soya, but Composition says 95% cotton, 5% soya. Please correct one of them.')
  })

  it('has nothing to say while either is blank or Fabric details names no percentages', () => {
    expect(problem('100% cotton')).toBeNull()
    expect(problem('', '100% cotton')).toBeNull()
    expect(problem('100% cotton', 'Woven in Ahmedabad, Gujarat')).toBeNull()
    expect(problem('Pure cotton', 'Woven in Ahmedabad, Gujarat')).toBeNull()
  })

  it('finds the starting catalogue in agreement', () => {
    for (const { slug, details } of PRODUCTS) expect(compositionProblem(details), slug).toBeNull()
  })
})

describe('fabricLines', () => {
  it('shows the composition whatever Fabric details says', () => {
    expect(fabricLines({ composition: '100% cotton, 140 g per square metre' })).toEqual(['100% cotton, 140 g per square metre'])
    expect(fabricLines({ composition: '100% cotton', outer: '100% cotton Oxford, woven in Ahmedabad' })).toEqual(['100% cotton Oxford, woven in Ahmedabad'])
    expect(fabricLines({ composition: '100% cotton', outer: 'Oxford, woven in Ahmedabad' })).toEqual(['100% cotton', 'Oxford, woven in Ahmedabad'])
    expect(fabricLines({ composition: '100% cotton', outer: 'Oxford, dyed with 20% less water' })).toEqual(['100% cotton', 'Oxford, dyed with 20% less water'])
    expect(fabricLines({ composition: '100% cotton', outer: '100% cotton Oxford, dyed with 20% less water' })).toEqual(['100% cotton Oxford, dyed with 20% less water'])
    // Saved before the two were compared: what the shop declares is Composition.
    expect(fabricLines({ composition: '98% cotton, 2% elastane', outer: '100% cotton Oxford' })).toEqual(['98% cotton, 2% elastane'])
    expect(fabricLines({ composition: '', outer: '100% cotton Oxford' })).toEqual(['100% cotton Oxford'])
  })
})
