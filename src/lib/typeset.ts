/** A unit that follows its number: temperatures, times of day, lengths and weights. */
const NUMBER_AND_UNIT = /(\d[½¼¾]?) (?=(?:°C|am|pm|cm|mm|kg|g)(?![\p{L}\p{N}]))/gu

/**
 * Keeps a number and its unit on one line: a no-break space in "30 °C", "10 am", "56 cm" and
 * "140 g", whoever wrote the text (the starting content or the office).
 */
export function keepUnits(text: string): string {
  return text.replace(NUMBER_AND_UNIT, '$1\u00a0')
}
