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
 * The city and state a PIN code brings to an address. They come a moment after it, and one given in that moment stays: `before`
 * is the address as the PIN code was typed, `now` as they come. A browser fills in a whole address at once, and what was typed
 * before the page was ready is told at once too (useTypedEarly); a small town would become the city of its district.
 */
export function placeFor(found: Partial<Place>, before: Place, now: Place): Place {
  const given = (field: keyof Place) => (now[field] === before[field] ? (found[field] ?? now[field]) : now[field])
  return { city: given('city'), stateCode: given('stateCode') }
}
