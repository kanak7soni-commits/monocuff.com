/**
 * Where the PIN codes of each state begin: their first three digits, by the state's GST code. India Post gives no list
 * of its own; these come from the PIN code table (src/server/data/pincodes.json, which stays on the server) and are held
 * to it by tests/unit/pin-states.test.ts. Some beginnings lie in two states (160: Chandigarh and Mohali in Punjab).
 */
const BEGINNINGS: Readonly<Record<string, string>> = {
  '01': '180-182 184-185 190-193',
  '02': '171-177',
  '03': '140-148 151-152 160',
  '04': '160',
  '05': '244 246-249 262-263',
  '06': '121-127 131-136',
  '07': '110',
  '08': '301-307 311-314 321-328 331-335 341-345',
  '09': '201-212 221-233 241-247 250-251 261-262 271-277 281-285',
  '10': '800-805 811-814 821 823-824 841-848 851-855',
  '11': '737',
  '12': '790-792',
  '13': '797-798',
  '14': '795',
  '15': '796',
  '16': '799',
  '17': '793-794',
  '18': '781-788',
  '19': '700 711-713 721-723 731-736 741-743',
  '20': '813-816 822 825-829 831-835',
  '21': '751-770',
  '22': '490-497',
  '23': '450-458 460-466 470-477 480-488',
  '24': '360-365 370 380 382-385 387-396',
  '26': '362 396',
  '27': '400-402 410-416 421-425 431 440-445',
  '29': '560-563 570-577 580-587 590-591',
  '30': '403',
  '31': '682',
  '32': '670-671 673 676 678-680 682-683 685-686 688-691 695',
  '33': '600-614 620-632 635-639 641-643',
  '34': '605 607 609 673',
  '35': '744',
  '36': '500-509',
  '37': '515-518 520-524 530-535',
  '38': '194',
}

const rangesOf = (stateCode: string) => (BEGINNINGS[stateCode]?.split(' ') ?? []).map((range) => range.split('-'))

/** Whether any of these beginnings of PIN codes ("400", "11", "560001") lies in the state with this GST code. */
export function anyInState(prefixes: readonly string[], stateCode: string): boolean {
  const ranges = rangesOf(stateCode)
  return prefixes.some((prefix) => {
    if (!/^[1-9]\d*$/.test(prefix)) return false
    // One of fewer digits stands for all that begin so: 11 for 110 to 119.
    const [least, most] = [prefix.padEnd(3, '0').slice(0, 3), prefix.padEnd(3, '9').slice(0, 3)]
    return ranges.some(([from, to = from]) => from! <= most && to! >= least)
  })
}

/** Whether these beginnings hold every PIN code of the state: "110" is all of Delhi, "400" a part of Maharashtra. */
export function allInState(prefixes: readonly string[], stateCode: string): boolean {
  const ranges = rangesOf(stateCode)
  return (
    ranges.length > 0 &&
    ranges.every(([from, to = from]) => {
      for (let n = Number(from); n <= Number(to); n++) if (!prefixes.some((prefix) => prefix !== '' && String(n).startsWith(prefix))) return false
      return true
    })
  )
}

/**
 * The home state named after the cities express delivery goes to: "the rest of Maharashtra" where one of their PIN
 * codes lies in it, and "Rajasthan", all of it, where none does. Null where nothing of it is left beside them and the
 * remote areas: Delhi, after Delhi NCR, or Assam.
 */
export function besideCities(state: { name: string; code: string }, expressPrefixes: readonly string[], remotePrefixes: readonly string[]): string | null {
  if (allInState([...expressPrefixes, ...remotePrefixes], state.code)) return null
  return anyInState(expressPrefixes, state.code) ? `the rest of ${state.name}` : state.name
}
