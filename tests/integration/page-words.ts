/** What staff read on the office's pages. A closed dialog draws none of its words, so they are read from the page's elements. */
import { isValidElement, type ReactNode } from 'react'

interface Said {
  title?: string
  intro?: ReactNode
  /** Whether the customer is told of it, in a sentence (ReceiveReturnDialog). */
  told?: string
  /** A dialog's fields. */
  fields?: readonly { label: string; hint?: string }[]
  /** What a refund's amount is measured by, and its reasons (RefundDialog). */
  maxNote?: string
  reasons?: readonly { label: string }[]
  /** A list of facts (KeyValue). */
  items?: readonly { label: string; value: ReactNode; hint?: ReactNode }[]
  children?: ReactNode
}

/** Components of a sentence, which draw its amounts; and the ones that only hold a dialog. */
const PLAIN = ['Amount', 'Typeset', 'ReturnedToUs']

/** The words of a part of a page, one line for each title, sentence, label and hint. */
export function wordsOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(wordsOf).join('')
  if (!isValidElement<Said>(node)) return ''
  const { type, props } = node
  if (typeof type === 'function' && PLAIN.includes(type.name)) return wordsOf((type as (props: Said) => ReactNode)(props))
  if (type === 'span' || type === 'strong') return wordsOf(props.children)
  const lines = [
    props.title,
    wordsOf(props.intro),
    props.told,
    ...(props.fields ?? []).flatMap((f) => [f.label, f.hint]),
    props.maxNote,
    ...(props.reasons ?? []).map((r) => r.label),
    ...(props.items ?? []).flatMap((i) => [i.label, wordsOf(i.value), wordsOf(i.hint)]),
    wordsOf(props.children),
  ]
  return `${lines.filter(Boolean).join('\n')}\n`
}
