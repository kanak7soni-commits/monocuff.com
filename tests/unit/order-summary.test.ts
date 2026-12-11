import { describe, expect, it } from 'vitest'
import { STARTING_RULES } from '@/lib/shop-rules'
import {
  arrivalLabel,
  deliveryRowLabel,
  itemNames,
  orderSummaryRows,
  orderTotals,
  paymentMethodDetail,
  paymentMethodName,
  piecesInSentence,
} from '@/lib/order-summary'

const line = {
  id: 7,
  name: 'The Ink Coat',
  fabricLine: 'in double-faced wool',
  colourName: 'Ink',
  sizeLabel: 'Size S (UK 8)',
  quantity: 2,
  unitPrice: 68_500_00,
  productSlug: 'the-ink-coat',
  imageSrc: '/images/products/ink-coat/main.jpg',
  imageAlt: 'Woman in the Ink Coat',
}

describe('order summary helpers', () => {
  it('turns stored lines into summary rows, linked or not', () => {
    expect(orderSummaryRows([line])[0]).toEqual({
      id: 7,
      name: 'The Ink Coat',
      fabricLine: 'in double-faced wool',
      colourName: 'Ink',
      sizeLabel: 'Size S (UK 8)',
      quantity: 2,
      unitPrice: 68_500_00,
      href: '/products/the-ink-coat',
      image: { src: '/images/products/ink-coat/main.jpg', alt: 'Woman in the Ink Coat' },
    })
    expect(orderSummaryRows([line], { link: false })[0]).not.toHaveProperty('href')
  })

  it('uses the stored totals as they are', () => {
    const t = orderTotals({ subtotal: 137_000_00, deliveryFee: 750_00, taxTotal: 20_898_00, total: 137_750_00, lines: [line] }, STARTING_RULES)
    expect(t).toMatchObject({ itemCount: 2, subtotal: 137_000_00, deliveryFee: 750_00, tax: 20_898_00, total: 137_750_00 })
    expect(t).not.toHaveProperty('emiFrom')
    expect(t.upiAvailable).toBe(false)
    expect(t.codAvailable).toBe(false)
  })

  it('writes dates and delivery rows in words', () => {
    expect(arrivalLabel('2026-10-29')).toBe('Thursday 29 October')
    expect(deliveryRowLabel('standard', 'Thursday 29 October')).toBe('Delivery, arrives Thursday 29 October')
    expect(deliveryRowLabel('express', 'Monday 26 October')).toBe('Express delivery, arrives Monday 26 October')
  })

  it('lists product names as a phrase', () => {
    expect(itemNames([])).toBe('')
    expect(itemNames(['The Ink Coat'])).toBe('The Ink Coat')
    expect(itemNames(['The Ink Coat', 'The Bias Slip'])).toBe('The Ink Coat and the Bias Slip')
    expect(itemNames(['The Ink Coat', 'The Bias Slip', 'The Roll-neck'])).toBe('The Ink Coat, the Bias Slip and the Roll-neck')
  })

  it('names a return’s pieces in the middle of a sentence, as the return card and the Account board do', () => {
    // "Return RT-0119: ₹12,800 refunded for the Atelier Shirt on 24 October."
    expect(piecesInSentence(['The Atelier Shirt'])).toBe('the Atelier Shirt')
    // "exchanged the Pinafore and the Atelier Shirt"
    expect(piecesInSentence(['The Pinafore', 'The Atelier Shirt'])).toBe('the Pinafore and the Atelier Shirt')
    expect(piecesInSentence(['The Ink Coat', 'The Bias Slip', 'The Roll-neck'])).toBe('the Ink Coat, the Bias Slip and the Roll-neck')
    // A name without "The" stays as it is.
    expect(piecesInSentence(['Driving Gloves'])).toBe('Driving Gloves')
    expect(piecesInSentence([])).toBe('')
  })

  it('names the payment method', () => {
    expect(paymentMethodName('upi')).toBe('UPI')
    expect(paymentMethodName('netbanking')).toBe('net banking')
    expect(paymentMethodDetail({ method: 'upi', upiId: 'ananyarao@okicici' })).toBe('UPI, ananyarao@okicici')
    expect(paymentMethodDetail({ method: 'upi' })).toBe('UPI, by QR code')
    expect(paymentMethodDetail({ method: 'card', cardLast4: '1111' })).toBe('Card ending 1111')
    expect(paymentMethodDetail({ method: 'netbanking' })).toBe('Net banking')
    expect(paymentMethodDetail({ method: 'cod' })).toBe('Cash on delivery')
    // An older payment the database still marks EMI (src/server/db/schema.ts) reads as the card it was made on.
    expect(paymentMethodDetail({ method: 'emi' as never, cardLast4: '4417' })).toBe('Card ending 4417')
    expect(paymentMethodDetail({ method: 'emi' as never })).toBe('Credit or debit card')
  })
})
