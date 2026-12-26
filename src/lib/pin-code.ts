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

interface Place {
  city: string
  stateCode: string
}

/**
 * The city and state a PIN code brings to an address. They come a moment after it, and a city given in that moment stays: `before`
 * is the address as the PIN code was typed, `now` as they come. A browser fills in a whole address at once, and what was typed
 * before the page was ready is told at once too (useTypedEarly); a small town would become the city of its district. The state is
 * always the PIN code's: an address kept since before Telangana still says Andhra Pradesh, and no order is taken for it.
 */
export function placeFor(found: Partial<Place>, before: Place, now: Place): Place {
  return { city: now.city === before.city ? (found.city ?? now.city) : now.city, stateCode: found.stateCode ?? now.stateCode }
}
