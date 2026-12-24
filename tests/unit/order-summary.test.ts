import { describe, expect, it } from 'vitest'
import { STARTING_RULES } from '@/lib/shop-rules'
import {
  arrivalLabel,
  feesPhrase,
  deliveryRowLabel,
  howMany,
  itemNames,
  namesApart,
  notInParcel,
  orderSummaryRows,
  orderTotals,
  paymentMethodDetail,
  paymentChoice,
  paymentMethodName,
  piecesInSentence,
  withQuantity,
} from '@/lib/order-summary'

const line = {
  id: 7,
  name: 'The Pinstripe Shirt',
  fabricLine: 'in cotton poplin',
  colourName: 'Ink',
  sizeLabel: 'Size S (38)',
  quantity: 2,
  unitPrice: 68_500_00,
  productSlug: 'the-pinstripe-shirt',
  imageSrc: '/images/products/pinstripe-shirt/main.jpg',
  imageAlt: 'Woman in the Pinstripe Shirt',
}

describe('order summary helpers', () => {
  it('turns stored lines into summary rows, linked or not', () => {
    expect(orderSummaryRows([line])[0]).toEqual({
      id: 7,
      name: 'The Pinstripe Shirt',
      fabricLine: 'in cotton poplin',
      colourName: 'Ink',
      sizeLabel: 'Size S (38)',
      quantity: 2,
      unitPrice: 68_500_00,
      href: '/products/the-pinstripe-shirt?colour=ink',
      image: { src: '/images/products/pinstripe-shirt/main.jpg', alt: 'Woman in the Pinstripe Shirt' },
    })
    expect(orderSummaryRows([line], { link: false })[0]).not.toHaveProperty('href')
  })

  it('uses the stored totals as they are', () => {
    const t = orderTotals(
      { subtotal: 137_000_00, discount: 0, deliveryMethod: 'express', deliveryFee: 750_00, deliveryDiscount: 0, codFee: 0, feeGstRate: 18, deliveryFeeTax: 114_41, codFeeTax: 0, taxTotal: 20_898_00, total: 137_750_00, lines: [line] },
      STARTING_RULES,
    )
    expect(t).toMatchObject({ itemCount: 2, subtotal: 137_000_00, delivery: 'express', deliveryFee: 750_00, deliveryFeeTax: 114_41, tax: 20_898_00, total: 137_750_00, freeDeliveryShortfall: 0 })
    expect(t).not.toHaveProperty('emiFrom')
    expect(t.upiAvailable).toBe(false)
    expect(t.codAvailable).toBe(false)
  })

  it('reads a cash on delivery order’s fees as stored, and judges the ways to pay without the cash fee', () => {
    const one = { ...line, quantity: 1 }
    const t = orderTotals(
      { subtotal: 699_00, discount: 0, deliveryMethod: 'standard', deliveryFee: 79_00, deliveryDiscount: 0, codFee: 49_00, feeGstRate: 5, deliveryFeeTax: 3_76, codFeeTax: 2_33, taxTotal: 39_38, total: 827_00, lines: [one] },
      { ...STARTING_RULES, upiMaxPerTransaction: 778_00, codMaxOrder: 778_00 },
    )
    expect(t).toMatchObject({ deliveryFee: 79_00, codFee: 49_00, codFeeTax: 2_33, total: 827_00, upiAvailable: true, codAvailable: true })
    expect(feesPhrase(t)).toBe('including ₹79 for delivery and ₹49 for cash on delivery')
    expect(feesPhrase({ deliveryFee: 0, codFee: 0 })).toBe('with free delivery')
    expect(feesPhrase({ deliveryFee: 0, codFee: 49_00 })).toBe('including ₹49 for cash on delivery, with free delivery')
  })

  it('keeps what a discount took off the delivery, which the total no longer holds', () => {
    const t = orderTotals(
      { subtotal: 849_00, discount: 0, deliveryMethod: 'standard', deliveryFee: 0, deliveryDiscount: 79_00, codFee: 0, feeGstRate: 5, deliveryFeeTax: 0, codFeeTax: 0, taxTotal: 40_43, total: 849_00, lines: [{ ...line, quantity: 1 }] },
      STARTING_RULES,
    )
    expect(t).toMatchObject({ deliveryFee: 0, deliveryDiscount: 79_00, discount: 0, total: 849_00 })
  })

  it('writes dates and delivery rows in words', () => {
    expect(arrivalLabel('2026-10-29')).toBe('Thursday 29 October')
    expect(deliveryRowLabel('standard', 'Thursday 29 October')).toBe('Delivery, arrives Thursday 29 October')
    expect(deliveryRowLabel('express', 'Monday 26 October')).toBe('Express delivery, arrives Monday 26 October')
  })

  it('lists product names as a phrase', () => {
    expect(itemNames([])).toBe('')
    expect(itemNames(['The Pinstripe Shirt'])).toBe('The Pinstripe Shirt')
    expect(itemNames(['The Pinstripe Shirt', 'The Poplin Shirt'])).toBe('The Pinstripe Shirt and the Poplin Shirt')
    expect(itemNames(['The Pinstripe Shirt', 'The Poplin Shirt', 'The Roll-neck'])).toBe('The Pinstripe Shirt, the Poplin Shirt and the Roll-neck')
  })

  it('names a return’s pieces in the middle of a sentence, as the return card and the Account board do', () => {
    // "Return RT-0119: ₹949 refunded for the Madras Check Shirt on 24 October."
    expect(piecesInSentence(['The Madras Check Shirt'])).toBe('the Madras Check Shirt')
    // "exchanged the Oxford Shirt and the Linen Shirt"
    expect(piecesInSentence(['The Oxford Shirt', 'The Linen Shirt'])).toBe('the Oxford Shirt and the Linen Shirt')
    expect(piecesInSentence(['The Pinstripe Shirt', 'The Poplin Shirt', 'The Roll-neck'])).toBe('the Pinstripe Shirt, the Poplin Shirt and the Roll-neck')
    // A name without "The" stays as it is.
    expect(piecesInSentence(['Chambray Shirt'])).toBe('Chambray Shirt')
    expect(piecesInSentence([])).toBe('')
  })

  it('tells two sizes or colours of one product apart', () => {
    const linen = { name: 'The Linen Shirt', colourName: 'White', size: 'L' }
    const tie = { name: 'The Tie', colourName: 'Navy', size: 'One size' }
    expect(namesApart([linen, { ...linen, name: 'The Oxford Shirt' }])).toEqual(['The Linen Shirt', 'The Oxford Shirt'])
    expect(piecesInSentence(namesApart([linen, { ...linen, size: 'M' }]))).toBe('the Linen Shirt (White, size L) and the Linen Shirt (White, size M)')
    expect(namesApart([tie, linen, { ...tie, colourName: 'Green' }])).toEqual(['The Tie (Navy, one size)', 'The Linen Shirt', 'The Tie (Green, one size)'])
    // Ordered in two sizes to keep one: the return of the other names it.
    expect(namesApart([linen], [linen, { ...linen, size: 'M' }, tie])).toEqual(['The Linen Shirt (White, size L)'])
    expect(namesApart([linen, tie], [{ ...linen }, { ...tie }])).toEqual(['The Linen Shirt', 'The Tie'])
  })

  it('says how many of an item are meant, where more than one was ordered', () => {
    expect([howMany(1, 1), howMany(1, 2), howMany(2, 2), howMany(2, 5), howMany(0, 2)]).toEqual([null, 'quantity 1 of 2', 'quantity 2', 'quantity 2 of 5', null])
    expect(withQuantity('The Oxford Shirt', 1, 1)).toBe('The Oxford Shirt')
    expect(withQuantity('The Oxford Shirt', 1, 2)).toBe('The Oxford Shirt (quantity 1 of 2)')
    // In the same brackets as its colour and size.
    expect(withQuantity('The Oxford Shirt (White, size L)', 2, 5)).toBe('The Oxford Shirt (White, size L, quantity 2 of 5)')
    expect(withQuantity('The Oxford Shirt (White, size L)', 2, 2)).toBe('The Oxford Shirt (White, size L, quantity 2)')
  })

  it('says how many of an item its return parcel held', () => {
    expect(notInParcel('the Oxford Shirt', 0, 1)).toBe('The parcel did not contain the Oxford Shirt.')
    expect(notInParcel('the Oxford Shirt', 1, 3)).toBe('For the Oxford Shirt, we received 1 item instead of 3.')
    expect(notInParcel('the Oxford Shirt', 2, 3)).toBe('For the Oxford Shirt, we received 2 items instead of 3.')
    expect(notInParcel('the Oxford Shirt', 2, 2)).toBeNull()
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
    // The choice made at checkout, before any payment says how: never "UPI, by QR code" for a UPI ID.
    expect(paymentChoice('upi')).toBe('UPI')
    expect(paymentChoice('card')).toBe('Credit or debit card')
    expect(paymentChoice('netbanking')).toBe('Net banking')
    expect(paymentChoice('cod')).toBe('Cash on delivery')
    // In a sentence too ("Paid ₹1,848 by card"), where it once read "by the payment method chosen".
    expect(paymentMethodName('emi' as never)).toBe('card')
    expect(paymentMethodName(null)).toBe('the payment method chosen')
    expect(paymentMethodDetail({ method: 'emi' as never })).toBe('Credit or debit card')
  })
})
