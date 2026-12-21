import { wordmarkDrawing, wordmarkWidth } from '@/lib/wordmark'
import styles from './Wordmark.module.css'

export interface WordmarkProps {
  /** The wordmark now (Settings, Store details): `brand.wordmark`. */
  wordmark: string
  /**
   * Its accessible name where it stands alone (the footer, the invoice): the store's name. Leave it
   * out inside a link that is named already ("Stitchford, home"): the wordmark is then hidden from
   * assistive technology, so the name is not read twice.
   */
  name?: string
  className?: string
}

/**
 * The wordmark (STITCHFORD.md §2.2): the store's drawing (src/theme/logo.ts) while the wordmark is the
 * word it spells, otherwise the wordmark as text in the house face. It is as tall as the
 * container's `--wordmark-height` (24 px when unset) and takes the text colour around it, so the
 * same wordmark is ink in the header and light on the footer. Works in Server and Client Components.
 */
export function Wordmark({ wordmark, name, className }: WordmarkProps) {
  const drawing = wordmarkDrawing(wordmark)
  const named = name ? ({ role: 'img', 'aria-label': name } as const) : ({ 'aria-hidden': true } as const)
  if (drawing) {
    const [x, y, width, height] = drawing.viewBox
    return (
      <svg
        viewBox={`${x} ${y} ${width} ${height}`}
        width={wordmarkWidth(24, drawing)}
        height={24}
        className={className ? `${styles.drawn} ${className}` : styles.drawn}
        focusable="false"
        data-wordmark="drawn"
        {...named}
      >
        <path fill="currentColor" d={drawing.path} />
      </svg>
    )
  }
  return (
    <span className={className ? `${styles.text} ${className}` : styles.text} data-wordmark="text" {...named}>
      {wordmark}
    </span>
  )
}
