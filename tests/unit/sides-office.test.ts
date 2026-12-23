import { describe, expect, it } from 'vitest'
import { hiddenFabricLine, notOnSaleLine, notOnShopLine, OFF_FOR_CUSTOMERS, productBanner, publishWhileOffLine, waitingForLine } from '@/lib/admin-sides'

/*
 * The office's marks for a piece of a side that is off (src/lib/admin-sides.ts). The shop sells men
 * only (STITCHFORD.md §3) and the office has no screen to turn a side on or off; the marks remain for
 * a row still filed under women, so each reads plainly for either side.
 */

describe('the marks on a closed side’s rows across the office', () => {
  it('marks its products, documents, fabrics and Notify me counts', () => {
    expect(notOnSaleLine('women')).toBe('Not on sale while Women is hidden')
    expect(productBanner('women')).toBe('Women is hidden, so this product is not on sale. Saved changes will appear when Women is visible again.')
    expect(notOnShopLine('women')).toBe('Not in the shop while Women is hidden')
    expect(publishWhileOffLine('women')).toBe('It will go on sale when Women is visible.')
    expect(OFF_FOR_CUSTOMERS).toBe('Hidden: customers cannot see this')
    expect(hiddenFabricLine('women')).toBe('Hidden: all its products are women’s, and Women is hidden.')
    expect(waitingForLine('women')).toBe('waiting for Women')
  })

  it('reads the same for the men’s side', () => {
    expect(notOnSaleLine('men')).toBe('Not on sale while Men is hidden')
    expect(hiddenFabricLine('men')).toBe('Hidden: all its products are men’s, and Men is hidden.')
    expect(waitingForLine('men')).toBe('waiting for Men')
  })
})
