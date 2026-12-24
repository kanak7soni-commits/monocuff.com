/** A unit that follows its number: temperatures, times of day, lengths and weights. */
const NUMBER_AND_UNIT = /(\d[½¼¾]?) (?=(?:°C|am|pm|cm|mm|kg|g)(?![\p{L}\p{N}]))/gu

/**
 * Keeps a number and its unit on one line: a no-break space in "30 °C", "10 am", "56 cm" and
 * "140 g", whoever wrote the text (the starting content or the office).
 */
export function keepUnits(text: string): string {
  return text.replace(NUMBER_AND_UNIT, '$1\u00a0')
}

/**
 * The first paragraph of a story, whose first letter is set as a drop cap: after a word of one letter
 * ("A shirt that fits well") the space would fall away at the start of the line, and the page would be
 * read out and copied as "Ashirt". A no-break space stays.
 */
export function afterDropCap(text: string): string {
  return text.replace(/^(\p{P}*\p{L}[*_]*) /u, '$1\u00a0')
}

/** India's scripts, each with the language most written in it. The shop's own words are English. */
const LANGUAGES = {
  hi: 'Devanagari',
  bn: 'Bengali',
  pa: 'Gurmukhi',
  gu: 'Gujarati',
  or: 'Oriya',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  ur: 'Arabic',
}

/** From the first letter of one script to the last, with the spaces, digits and signs between them and a danda after them. */
const RUNS = new RegExp(
  Object.entries(LANGUAGES)
    .map(([lang, script]) => `(?<${lang}>\\p{Script=${script}}(?:(?:(?!\\p{Script=${script}})\\P{L})*\\p{Script=${script}})*[\\p{M}\u0964\u0965]*)`)
    .join('|'),
  'gu',
)
const IN_ANOTHER_SCRIPT = /[\u0600-\u06ff\u0900-\u0d7f]/

/**
 * The words split where their script changes, each run with its language, for a screen reader's voice
 * and the browser's choice of font: "Kurtas कुर्ते" is English and then Hindi. A run without a
 * language is in English, the page's own.
 */
export function byLanguage(text: string): { text: string; lang?: string }[] {
  if (!IN_ANOTHER_SCRIPT.test(text)) return [{ text }]
  const runs: { text: string; lang?: string }[] = []
  let from = 0
  for (const match of text.matchAll(RUNS)) {
    if (match.index > from) runs.push({ text: text.slice(from, match.index) })
    runs.push({ text: match[0], lang: Object.entries(match.groups!).find(([, words]) => words)![0] })
    from = match.index + match[0].length
  }
  if (from < text.length) runs.push({ text: text.slice(from) })
  return runs
}
