/**
 * An order's address as it is written out: its lines, blank ones left out (an order taken at a stall
 * and handed over there has a state of sale and no address). Pure.
 */

export interface WrittenAddress {
  line1: string
  line2: string
  city: string
  stateName: string
  pin: string
}

/** The lines above the town: "Flat 402, Sea Breeze Apartments", "Turner Road, Bandra West". */
export function streetLines(address: Pick<WrittenAddress, 'line1' | 'line2'>): string[] {
  return [address.line1, address.line2].filter(Boolean)
}

/** "Mumbai, Maharashtra", or the state alone. */
export function townAndState(address: Pick<WrittenAddress, 'city' | 'stateName'>): string {
  return [address.city, address.stateName].filter(Boolean).join(', ')
}

/** The whole address in one sentence's worth: "Flat 402, Sea Breeze Apartments, Turner Road, Bandra West, Mumbai, Maharashtra 400050". */
export function addressInline(address: WrittenAddress): string {
  return `${[...streetLines(address), townAndState(address)].join(', ')}${address.pin ? ` ${address.pin}` : ''}`
}
