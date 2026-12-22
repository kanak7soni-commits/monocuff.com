import type { ReactNode } from 'react'
import { keepUnits } from '@/lib/typeset'
import type { CareInstruction } from '@/server/db/schema'
import styles from './CareSymbol.module.css'

export type CareSymbolName = CareInstruction['symbol']

/* ISO 3758 care symbols on a 24 px grid with 1.2 px strokes, as drawn on the care label. */
const tub = 'M2.5 7 4.5 19h15l2-12M2.5 7c1.6-1.6 3.2-1.6 4.8 0s3.2 1.6 4.7 0 3.2-1.6 4.7 0 3.2 1.6 4.8 0'
const iron = 'M3 18h18l-.8-4.6C19.6 10.3 17.4 8.5 14.4 8.5H6.6L3 18Z'
const square = 'M3.5 3.5h17v17h-17Z'

const drawings: Record<CareSymbolName, ReactNode> = {
  'machine-wash-30': (
    <>
      <path d={tub} />
      {/* The highest washing temperature, in degrees Celsius, written in the tub. */}
      <text x="12" y="16.6" textAnchor="middle" fontSize="6.6" fontWeight="600" fill="currentColor" stroke="none">
        30
      </text>
    </>
  ),
  'do-not-wash': <path d={`${tub}M6 10l12 7M18 10 6 17`} />,
  'hand-wash': (
    <>
      <path d={tub} />
      {/* A hand dipped into the tub. */}
      <path d="M9.4 16.2c-.5-1.9.1-3.6 1.5-4.6l1.2-3.1c.2-.6 1.1-.4 1 .2l-.4 2 2-3.2c.3-.5 1.2-.2 1 .4l-1.3 2.8 1.6-2c.4-.5 1.2-.1.9.5l-1.5 2.6 1.2-.9c.5-.3 1 .3.6.7l-2.2 2.4c-.9 1-2.1 1.5-3.4 1.4" strokeLinejoin="round" />
    </>
  ),
  'do-not-bleach': <path d="M12 3.5 21.5 20h-19ZM8 10l8 8M16 10l-8 8" />,
  'iron-low': (
    <>
      <path d={iron} />
      <circle cx="12.5" cy="14.2" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  'iron-medium': (
    <>
      <path d={iron} />
      <circle cx="10.5" cy="14.2" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="14.2" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  'dry-clean': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M10 16.5V8h2.6a2.3 2.3 0 0 1 0 4.6H10" />
    </>
  ),
  'do-not-tumble': (
    <>
      <path d={`${square}M4 4l16 16M20 4 4 20`} />
      <circle cx="12" cy="12" r="6" />
    </>
  ),
  'tumble-dry-low': (
    <>
      <path d={square} />
      <circle cx="12" cy="12" r="6" />
      {/* One dot: low heat. */}
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  // Line drying is the line down the square; the two strokes in its corner mean in the shade.
  'line-dry-shade': <path d={`${square}M12 6.5v11M3.8 8.2 8.2 3.8M3.8 11.2 11.2 3.8`} />,
  'do-not-dry-clean': (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M4 4l16 16M20 4 4 20" />
    </>
  ),
}

export interface CareSymbolProps {
  symbol: CareSymbolName
  /** The instruction in words ("Dry clean only"); always shown beside the symbol. */
  label: string
  className?: string
}

/** A drawn ISO 3758 care symbol with its instruction written beside it. */
export function CareSymbol({ symbol, label, className }: CareSymbolProps) {
  return (
    <span className={className ? `${styles.care} ${className}` : styles.care}>
      <svg
        className={styles.symbol}
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        aria-hidden="true"
        focusable="false"
      >
        {drawings[symbol]}
      </svg>
      <span className={styles.label}>{keepUnits(label)}</span>
    </span>
  )
}
