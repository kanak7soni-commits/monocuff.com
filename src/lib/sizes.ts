/** Size systems and the conversion lines shown under size buttons. */

export type SizeSystem = 'women-letter' | 'men-chest' | 'men-letter' | 'one-size' | 'glove'

const WOMEN: Record<string, { uk: number; eu: number }> = {
  XS: { uk: 6, eu: 34 },
  S: { uk: 8, eu: 36 },
  M: { uk: 10, eu: 38 },
  L: { uk: 12, eu: 40 },
  XL: { uk: 14, eu: 42 },
}

/** "S is UK 8 and EU 36." (India follows UK numbering.) */
export function sizeConversionLine(system: SizeSystem, size: string): string | null {
  switch (system) {
    case 'women-letter': {
      const c = WOMEN[size]
      return c ? `${size} is UK ${c.uk} and EU ${c.eu}.` : null
    }
    case 'men-chest':
      return `Chest size in inches: ${size} fits a ${size} in chest.`
    case 'glove':
      return `Glove size ${size} fits a hand measuring ${size} in around the knuckles.`
    default:
      return null
  }
}

/** How a chosen size reads in the bag and on orders: "Size S (UK 8)", "Size 40", "One size". */
export function sizeLabel(system: SizeSystem, size: string): string {
  if (system === 'one-size') return 'One size'
  if (system === 'women-letter') {
    const c = WOMEN[size]
    return c ? `Size ${size} (UK ${c.uk})` : `Size ${size}`
  }
  return `Size ${size}`
}

/** Feet and inches first, centimetres in brackets: 177 → "5 ft 10 in (177 cm)", 183 → "6 ft (183 cm)". */
export function heightLabel(cm: number): string {
  const totalInches = Math.round(cm / 2.54)
  const feet = Math.floor(totalInches / 12)
  const inches = totalInches % 12
  return `${feet} ft${inches ? ` ${inches} in` : ''} (${cm} cm)`
}

export function cmToIn(cm: number): number {
  return Math.round((cm / 2.54) * 10) / 10
}
