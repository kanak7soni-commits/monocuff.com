import type { ReactNode } from 'react'
import { keepUnits } from '@/lib/typeset'

/** "T-shirt", "T-shirts", "T-Shirt" (a browser may otherwise end a line after the hyphen), and amounts: "₹999", "₹1,48,000". */
const SET_APART = /\bT-shirts?\b|₹ ?\d+(?:,\d+)*(?:\.\d+)?/gi

/**
 * The owner's words as the shop sets them: "The Heavyweight T-Shirt" breaks before "T-Shirt" and
 * never inside it, a number stays with its unit ("30 °C", "10 am"), and an amount is always in the
 * shop face, on one line, whatever face the words around it are in (DESIGN.md §5.2), so a title or
 * a heading can say "Shirts from ₹699". The words themselves do not change, so search, copying and
 * screen readers get them as written.
 */
export function Typeset({ text }: { text: string }) {
  const words = keepUnits(text)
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
  return parts
}
