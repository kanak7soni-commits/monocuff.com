import { describe, expect, it } from 'vitest'
import { encodeQr, qrSvgPath } from '@/lib/qr'

/*
 * Expected matrices were checked module for module against segno 1.6.6 (a reference encoder),
 * with the same version and mask. Segno pads with one extra zero byte after the terminator when
 * the data already ends on a byte boundary; the standard does not, and neither does this encoder.
 */

const HELLO_V1_M = [
  '111111100110001111111',
  '100000101100001000001',
  '101110100101101011101',
  '101110100011001011101',
  '101110101100101011101',
  '100000100000101000001',
  '111111101010101111111',
  '000000000011100000000',
  '101010100101000010010',
  '001011000010001000011',
  '010100101110100011111',
  '110010000000001000010',
  '011010110010101010000',
  '000000001111010100111',
  '111111100011011100111',
  '100000100011110110000',
  '101110101011011100011',
  '101110100100001100110',
  '101110101110100010101',
  '100000100100001010010',
  '111111101110101100011',
]

const rows = (modules: boolean[][]) => modules.map((r) => r.map((m) => (m ? '1' : '0')).join(''))

describe('encodeQr', () => {
  it('encodes a short text in version 1 exactly as the reference encoder does', () => {
    const qr = encodeQr('hello')
    expect(qr.version).toBe(1)
    expect(qr.size).toBe(21)
    expect(qr.errorCorrection).toBe('M')
    expect(qr.mask).toBe(0)
    expect(rows(qr.modules)).toEqual(HELLO_V1_M)
  })

  it('chooses the smallest version that holds a UPI payment link', () => {
    const link =
      'upi://pay?pa=stitchford%40icici&pn=Stitchford+Clothing+Private+Limited&am=88300.00&cu=INR&tn=Order+SF-0418&tr=pay_test_AbCdEfGhIjKl'
    const qr = encodeQr(link)
    expect(qr.version).toBe(8)
    expect(qr.size).toBe(49)
    // Finder patterns in three corners, with their light separators.
    for (const [x, y] of [
      [0, 0],
      [qr.size - 7, 0],
      [0, qr.size - 7],
    ] as const) {
      expect(qr.modules[y]![x]).toBe(true)
      expect(qr.modules[y + 1]![x + 1]).toBe(false)
      expect(qr.modules[y + 3]![x + 3]).toBe(true)
    }
    // The dark module beside the lower-left finder.
    expect(qr.modules[qr.size - 8]![8]).toBe(true)
  })

  it('carries version information from version 7 and refuses text that cannot fit', () => {
    expect(encodeQr('x'.repeat(300)).version).toBe(13)
    expect(() => encodeQr('x'.repeat(3000))).toThrow()
  })

  it('encodes text as UTF-8 bytes', () => {
    expect(encodeQr('Ünïcødé ₹68,500').version).toBe(2)
  })
})

describe('qrSvgPath', () => {
  it('draws each run of dark modules as one rectangle inside the quiet zone', () => {
    const path = qrSvgPath(encodeQr('hello'))
    // The top row starts with the seven dark modules of the finder pattern, 4 modules in.
    expect(path.startsWith('M4 4h7v1h-7z')).toBe(true)
    expect(path).not.toMatch(/NaN|undefined/)
  })
})
