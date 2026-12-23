import { describe, expect, it } from 'vitest'
import { amountInWords, documentNumber, financialYear, numberInWords } from '@/lib/invoice'
import { rupees } from '@/lib/money'

describe('numberInWords (Indian system)', () => {
  it('writes lakhs and crores', () => {
    expect(numberInWords(88_300)).toBe('eighty-eight thousand three hundred')
    expect(numberInWords(1_48_000)).toBe('one lakh forty-eight thousand')
    expect(numberInWords(12_50_000)).toBe('twelve lakh fifty thousand')
    expect(numberInWords(2_03_45_678)).toBe('two crore three lakh forty-five thousand six hundred and seventy-eight')
    expect(numberInWords(950)).toBe('nine hundred and fifty')
    expect(numberInWords(0)).toBe('zero')
  })
  it('writes amounts for invoices', () => {
    expect(amountInWords(rupees(88_300))).toBe('Rupees eighty-eight thousand three hundred only')
    expect(amountInWords(13_469_49)).toBe('Rupees thirteen thousand four hundred and sixty-nine and forty-nine paise only')
  })
})

describe('invoice numbering', () => {
  it('uses the April–March financial year in IST', () => {
    expect(financialYear(new Date('2026-10-25T06:00:00Z'))).toBe('2026-27')
    expect(financialYear(new Date('2027-03-31T18:00:00Z'))).toBe('2026-27') // 31 March 23:30 IST
    expect(financialYear(new Date('2027-03-31T19:00:00Z'))).toBe('2027-28') // 1 April 00:30 IST
  })

  it('never writes more than the 16 characters GST allows', () => {
    expect(documentNumber('SF', '2026-27', 419)).toBe('SF/2026-27/0419')
    expect(documentNumber('SFD', '2026-27', 419)).toBe('SFD/2026-27/0419')
    expect(documentNumber('SFD', '2026-27', 10_419)).toBe('SFD/26-27/10419')
    expect(documentNumber('SFD', '2026-27', 999_999)).toHaveLength(16)
  })
})
