/**
 * EMI figures shown to shoppers. No-cost plans divide the price equally (the bank's interest
 * is offset by an instant discount); interest-bearing plans use the standard reducing-balance
 * formula EMI = P·r·(1+r)^n / ((1+r)^n − 1). Monthly figures are rounded up to the rupee.
 */

import { ceilToRupee, type Paise } from './money'
import type { ShopRules } from './shop-rules'

/** The store's EMI terms (Settings, Policies): `ShopRules` or the policies settings fit. */
export type EmiTerms = Pick<ShopRules, 'emiMinOrder' | 'emiNoCostMonths' | 'emiInterestMonths' | 'emiAnnualInterestRate'>

export interface EmiPlan {
  months: number
  noCost: boolean
  monthly: Paise
  /** Total interest payable over the plan; zero for no-cost plans. */
  interest: Paise
  total: Paise
}

export function noCostMonthly(amount: Paise, months: number): Paise {
  return ceilToRupee(amount / months)
}

export function interestMonthly(amount: Paise, months: number, annualRate: number): Paise {
  const r = annualRate / 12
  const factor = (1 + r) ** months
  return ceilToRupee((amount * r * factor) / (factor - 1))
}

export function emiPlans(amount: Paise, terms: Omit<EmiTerms, 'emiMinOrder'>): EmiPlan[] {
  const { emiNoCostMonths, emiInterestMonths, emiAnnualInterestRate } = terms
  const noCost = emiNoCostMonths.map((months) => {
    const monthly = noCostMonthly(amount, months)
    return { months, noCost: true, monthly, interest: 0, total: amount }
  })
  const withInterest = emiInterestMonths.map((months) => {
    const monthly = interestMonthly(amount, months, emiAnnualInterestRate)
    const total = monthly * months
    return { months, noCost: false, monthly, interest: total - amount, total }
  })
  return [...noCost, ...withInterest]
}

/** The lowest monthly figure among no-cost plans, for "No-cost EMI from ₹… a month". */
export function noCostEmiFrom(amount: Paise, terms: Pick<EmiTerms, 'emiMinOrder' | 'emiNoCostMonths'>): Paise | null {
  if (amount < terms.emiMinOrder) return null
  const longest = Math.max(...terms.emiNoCostMonths)
  return noCostMonthly(amount, longest)
}
