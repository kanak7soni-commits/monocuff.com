import { Fragment, type ReactNode } from 'react'
import { byLanguage, keepUnits } from '@/lib/typeset'

/**
 * "T-shirt", "T-shirts", "T-Shirt" (a browser may otherwise end a line after the hyphen), amounts: "₹999", "₹1,48,000",
 * the numbers of orders, returns and complaints ("SF-0419"), and telephone numbers: "+91 22 4000 1234", "1800 123 4567", "98200 00000".
 */
const SET_APART = /\bT-shirts?\b|\b(?:SF|RT|GR)-\d{4,}\b|₹ ?\d+(?:,\d+)*(?:\.\d+)?|(?:\+91 )?\b\d{2,5}(?: \d{3,7}){1,4}\b/gi

/**
 * The owner's words as the shop sets them: "The Heavyweight T-Shirt" breaks before "T-Shirt" and
 * never inside it, a number stays with its unit ("30 °C", "10 am"), a telephone number or an order's
 * number stays on one line, and an amount is always in the shop face, on one line, whatever face the words around it are in (DESIGN.md §5.2), so a title or
 * a heading can say "Shirts from ₹699". A line break in a text of several lines (an address, opening
 * hours) is one here too, and words in Hindi or another language of India are marked as such, so that
 * a screen reader reads them in that language. The words themselves do not change, so search, copying
 * and screen readers get them as written.
 *
 * Words of several parts come in one element. In a link, a title or a message laid out as a row (`display: flex`), each part would
 * otherwise stand by itself, with the row's gap beside it and without the spaces around it: "Cancel order  SF-0419  ?".
 */
export function Typeset({ text }: { text: string }) {
  const lines = keepUnits(text).split(/\r\n?|\n/)
  const set =
    lines.length === 1
      ? setLine(lines[0]!)
      : lines.map((line, index) => (
          <Fragment key={index}>
            {index > 0 ? <br /> : null}
            {setLine(line)}
          </Fragment>
        ))
  return Array.isArray(set) ? <span>{set}</span> : set
}

function setLine(line: string): ReactNode {
  const runs = byLanguage(line)
  if (runs.length === 1 && !runs[0]!.lang) return setRun(line)
  const parts = runs.map(({ text, lang }, index) =>
    lang ? (
      <span key={index} lang={lang}>
        {setRun(text)}
      </span>
    ) : (
      <Fragment key={index}>{setRun(text)}</Fragment>
    ),
  )
  return parts.length === 1 ? parts[0] : parts
}

function setRun(words: string): ReactNode {
  const parts: ReactNode[] = []
  let from = 0
  for (const match of words.matchAll(SET_APART)) {
    if (match.index > from) parts.push(words.slice(from, match.index))
    parts.push(
      <span key={match.index} className={match[0].startsWith('₹') ? 'price' : 'unbroken'}>
        {match[0]}
      </span>,
    )
    from = match.index + match[0].length
  }
  if (!parts.length) return words
  if (from < words.length) parts.push(words.slice(from))
  return parts.length === 1 ? parts[0] : parts
}
