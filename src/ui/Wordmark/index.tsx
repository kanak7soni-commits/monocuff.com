import Image from 'next/image'
import type { Brand } from '@/lib/site/settings'
import { logoScale, wordmarkDrawing, wordmarkWidth } from '@/lib/wordmark'
import styles from './Wordmark.module.css'

export interface WordmarkProps {
  /** The store's name, wordmark and logo now (Settings, Store details): `brandOf(settings)`. */
  brand: Brand
  /** `dark` on the footer's green: the logo for dark grounds, else the wordmark in the light text there. */
  ground?: 'light' | 'dark'
  /**
   * Whether it stands alone (the footer, the invoice) and so is named with the store's name. Leave
   * it out inside a link that is named already ("Stitchford, home"): it is then hidden from
   * assistive technology, so the name is not read twice.
   */
  named?: boolean
  className?: string
}

/** The tallest a wordmark is set in the shop (the desktop header), for the logo's file: sharp on screens of twice the pixels. */
const TALLEST = 27

/**
 * The store's logo when it has one, otherwise the wordmark (STITCHFORD.md §2.2): the store's drawing
 * (src/theme/logo.ts) while the wordmark is the word it spells, or the wordmark as text in the house
 * face. It is as tall as the container's `--wordmark-height` (24 px when unset); a logo is made a
 * little taller or shorter than that, by its shape, so it weighs the same on the page (`logoScale`).
 * A wordmark takes the text colour around it, so the same one is ink in the header and light on the
 * footer. Works in Server and Client Components.
 */
export function Wordmark({ brand, ground = 'light', named = false, className }: WordmarkProps) {
  const logo = ground === 'dark' ? brand.logoDark : brand.logo
  if (logo) {
    const scale = logoScale(logo)
    const height = Math.round(TALLEST * scale)
    return (
      <Image
        src={logo.src}
        alt={named ? brand.name : ''}
        width={Math.round((height * logo.width) / logo.height)}
        height={height}
        quality={90}
        loading="eager"
        className={className ? `${styles.logo} ${className}` : styles.logo}
        style={{ '--logo-scale': scale, aspectRatio: `${logo.width} / ${logo.height}` } as React.CSSProperties}
        data-wordmark="logo"
      />
    )
  }
  const drawing = wordmarkDrawing(brand.wordmark)
  const label = named ? ({ role: 'img', 'aria-label': brand.name } as const) : ({ 'aria-hidden': true } as const)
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
        {...label}
      >
        <path fill="currentColor" d={drawing.path} />
      </svg>
    )
  }
  return (
    <span className={className ? `${styles.text} ${className}` : styles.text} data-wordmark="text" {...label}>
      {brand.wordmark}
    </span>
  )
}
