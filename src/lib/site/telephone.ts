/**
 * Telephone numbers as the store states them (Settings, Contact and legal) and the links they make.
 * Pure: the settings' schemas, the starting content and the office's live notes share it.
 */

/** The digits of a toll-free number: 1800 or 1860 and four to seven more ("1800 123 4567", "1860 2662 100", "1800 1234"). */
const TOLL_FREE = /^18[06]0\d{4,7}$/

const digitsOf = (value: string) => value.replace(/\D/g, '')

/** Whether a number is toll-free (1800) or charged as a local call (1860): dialled as it is, within India only. */
export function tollFree(phone: string): boolean {
  return !phone.trim().startsWith('+') && TOLL_FREE.test(digitsOf(phone))
}

/**
 * A number as the shop writes it, or null when it is none customers in India can dial: a landline or
 * mobile with +91 and ten digits, or a toll-free 1800 or 1860 number without it. Typed the way it is
 * written on a card ("022 4000 1234", "98200-00000", "+91 1800 123 4567"), it is put in that form;
 * the spaces stay where they were typed.
 */
export function phoneNumber(typed: string): string | null {
  const value = typed.replace(/[().\-\u2010-\u2013\s]+/g, ' ').trim()
  if (!/^\+? ?[\d ]+$/.test(value)) return null
  const digits = digitsOf(value)
  const plus = value.startsWith('+')
  if (!plus && TOLL_FREE.test(digits)) return value
  // The country's code before a toll-free number. Ten digits without a + are a number of their own ("91180 01234").
  if ((plus || digits.length > 10) && digits.startsWith('91') && TOLL_FREE.test(digits.slice(2))) return value.replace(/^\+? ?9 ?1 ?/, '')
  // +91 or 91, then ten digits that do not start with the trunk 0.
  if (/^91[1-9]\d{9}$/.test(digits)) return plus ? value : `+${value}`
  if (plus) return null
  if (/^0?[1-9]\d{9}$/.test(digits)) return `+91 ${value.replace(/^0 ?/, '')}`
  return null
}

/** "+91 22 4000 1234" → "tel:+912240001234"; "1800 123 4567" → "tel:18001234567". */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

/** "+91 22 4000 1234" → "https://wa.me/912240001234" (with the country's code, whatever the number). */
export function whatsappHref(phone: string): string {
  const digits = digitsOf(phone)
  return `https://wa.me/${tollFree(phone) ? `91${digits}` : digits}`
}
