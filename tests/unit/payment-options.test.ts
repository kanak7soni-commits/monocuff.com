/**
 * The checkout's payment choices rendered to HTML (Checkout and PaymentStates boards): every way to
 * pay keeps its plain accessible name, and EMI is not one of them (MONOCUFF.md §5).
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { methodAvailability, PaymentOptions, paymentInput, type PaymentState } from '@/app/(checkout)/checkout/PaymentOptions'
import { STARTING_RULES } from '@/lib/shop-rules'

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const state = (patch: Partial<PaymentState> = {}): PaymentState => ({
  method: 'card',
  upiFlow: 'collect',
  upiId: '',
  bank: 'HDFC Bank',
  ...patch,
})

const render = (value: PaymentState, total = 88_300_00) =>
  renderToStaticMarkup(
    h(PaymentOptions, {
      value,
      onChange: () => {},
      total,
      allowCod: true,
      netbankingBanks: ['HDFC Bank', 'ICICI Bank'],
      idPrefix: 'co',
      legend: 'How you would like to pay',
      rules: STARTING_RULES,
    }),
  )

describe('PaymentOptions', () => {
  it('offers UPI, card, net banking and cash on delivery, and never EMI', () => {
    for (const total of [699_00, 1_848_00, 88_300_00]) {
      const markup = render(state(), total)
      expect(markup).not.toContain('co-pm-emi')
      expect(text(markup)).not.toMatch(/\bEMI\b|instalment|a month on select credit cards/i)
    }
    expect(Object.keys(methodAvailability(1_848_00, true, STARTING_RULES)).sort()).toEqual(['card', 'cod', 'netbanking', 'upi'])
    expect(paymentInput(state({ method: 'netbanking' }), 'netbanking')).toEqual({ method: 'netbanking', bank: 'HDFC Bank' })
  })

  it('keeps each way to pay named by its title alone', () => {
    const markup = render(state({ method: 'upi' }))
    for (const [key, name] of [
      ['upi', 'UPI'],
      ['card', 'Credit or debit card'],
      ['netbanking', 'Net banking'],
      ['cod', 'Cash on delivery'],
    ]) {
      expect(markup).toContain(`aria-labelledby="co-pm-${key}-title"`)
      expect(markup).toMatch(new RegExp(`id="co-pm-${key}-title"[^>]*><span[^>]*>${name}</span></span>`))
    }
  })
})
