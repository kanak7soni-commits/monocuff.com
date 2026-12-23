/** Whether a value is written as an Indian PIN code: six digits, the first never 0. */
export function isPinCode(value: string): boolean {
  return /^[1-9]\d{5}$/.test(value)
}

/**
 * What a PIN code field keeps of what is typed, pasted or filled in: the first six digits, so "400 050", as
 * addresses write it, is 400050. The field itself sets no `maxLength`, nor does one for a mobile number: the
 * browser would cut the text before its spaces are taken out, and the last figure with it.
 */
export function pinCodeTyped(text: string): string {
  return text.replace(/\D/g, '').slice(0, 6)
}
