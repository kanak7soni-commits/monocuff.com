/**
 * Money is always held as an integer number of paise (₹1 = 100 paise) so that sums,
 * tax splits and refunds never pick up floating-point error. Format only at the edge.
 */

export type Paise = number

const groupRupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const groupWithPaise = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function rupees(amount: number): Paise {
  return Math.round(amount * 100)
}

export function assertPaise(value: number): Paise {
  if (!Number.isSafeInteger(value)) throw new Error(`Amount must be a whole number of paise, got ${value}`)
  return value
}

/**
 * ₹ directly before the number, Indian digit grouping, no paise when the amount is whole:
 * 68_500_00 → "₹68,500", 1_48_000_00 → "₹1,48,000", 12_345_50 → "₹12,345.50".
 */
export function formatINR(amount: Paise): string {
  assertPaise(amount)
  const negative = amount < 0
  const abs = Math.abs(amount)
  const body = abs % 100 === 0 ? groupRupees.format(abs / 100) : groupWithPaise.format(abs / 100)
  return `${negative ? '−' : ''}₹${body}`
}

/** A figure whose commas stand between thousands ("104,900") or between thousands, lakhs and crores ("1,04,900"). */
const SEPARATED = /^(\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})+,\d{3})(\.\d*)?$/

/**
 * A figure as typed, without its thousands separators: "1,299" → "1299", "1,04,900.50" → "104900.50".
 * Null when a comma stands anywhere else: "1099,00", as many spreadsheets write ₹1,099, must never be
 * read as ₹1,09,900.
 */
export function withoutSeparators(figure: string): string | null {
  if (!figure.includes(',')) return figure
  return SEPARATED.test(figure) ? figure.replaceAll(',', '') : null
}

/** Spoken form for screen readers and aria labels: "68,500 rupees". */
export function formatINRSpoken(amount: Paise): string {
  assertPaise(amount)
  const abs = Math.abs(amount)
  const whole = groupRupees.format(Math.floor(abs / 100))
  const paise = abs % 100
  return `${amount < 0 ? 'minus ' : ''}${whole} rupees${paise ? ` and ${paise} paise` : ''}`
}

export function sum(values: readonly Paise[]): Paise {
  return values.reduce((total, v) => total + assertPaise(v), 0)
}
