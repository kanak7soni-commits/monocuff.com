/** What staff read in the office's dialogs. A closed dialog draws none of its words, so they are read from the page's elements. */
import { isValidElement, type ReactNode } from 'react'

interface Said {
  title?: string
  intro?: ReactNode
  fields?: readonly { label: string; hint?: string }[]
  children?: ReactNode
}

/** Components of a sentence, which draw its amounts; and the ones that only hold dialogs. */
const PLAIN = ['Amount', 'Typeset', 'ReturnedToUs']

/** The words of a part of a page, one line for each dialog's title, sentence, label and hint. */
export function wordsOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(wordsOf).join('')
  if (!isValidElement<Said>(node)) return ''
  const { type, props } = node
  if (typeof type === 'function' && PLAIN.includes(type.name)) return wordsOf((type as (props: Said) => ReactNode)(props))
  if (type === 'span') return wordsOf(props.children)
  const lines = [props.title, wordsOf(props.intro), ...(props.fields ?? []).flatMap((f) => [f.label, f.hint]), wordsOf(props.children)]
  return `${lines.filter(Boolean).join('\n')}\n`
}
