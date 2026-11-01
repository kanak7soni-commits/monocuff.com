/**
 * The checkout's payment choices rendered to HTML (Checkout and PaymentStates boards): the EMI
 * plan is named as on the board, with the issuing bank on its own line, and every way to pay
 * keeps its plain accessible name.
 */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PaymentOptions, type PaymentState } from '@/app/(checkout)/checkout/PaymentOptions'
import { STARTING_RULES } from '@/lib/shop-rules'

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const state = (patch: Partial<PaymentState> = {}): PaymentState => ({
  method: 'emi',
  upiFlow: 'collect',
  upiId: '',
  bank: 'HDFC Bank',
  emiBank: 'HDFC Bank',
  emiMonths: 6,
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
      emiBanks: ['HDFC Bank', 'ICICI Bank', 'Axis Bank', 'SBI Card'],
      idPrefix: 'co',
      legend: 'How you would like to pay',
      rules: STARTING_RULES,
    }),
  )

describe('PaymentOptions', () => {
  it('names the EMI plan as on the PaymentStates board, with the bank on its own line', () => {
    const words = text(render(state()))
    expect(words).toContain('No-cost EMI for 6 months')
    expect(words).toContain('Credit card issued by HDFC Bank')
    expect(words).toContain('Total payable ₹88,300')
  })

  it('never puts "a" before a bank whose name starts with a vowel sound', () => {
    for (const emiBank of ['ICICI Bank', 'Axis Bank', 'SBI Card', 'HDFC Bank']) {
      const words = text(render(state({ emiBank, emiMonths: 9 })))
      expect(words).toContain('EMI for 9 months')
      expect(words).toContain(`Credit card issued by ${emiBank}`)
      expect(words).not.toMatch(/\ba (ICICI|Axis|SBI|HDFC)\b/)
    }
  })

  it('keeps each way to pay named by its title alone', () => {
    const markup = render(state({ method: 'upi' }))
    for (const [key, name] of [
      ['upi', 'UPI'],
      ['card', 'Credit or debit card'],
      ['netbanking', 'Net banking'],
      ['emi', 'EMI'],
      ['cod', 'Cash on delivery'],
    ]) {
      expect(markup).toContain(`aria-labelledby="co-pm-${key}-title"`)
      expect(markup).toMatch(new RegExp(`id="co-pm-${key}-title"[^>]*><span[^>]*>${name}</span></span>`))
    }
  })
})
