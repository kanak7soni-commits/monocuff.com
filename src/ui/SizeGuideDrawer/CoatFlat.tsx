import styles from './SizeGuideDrawer.module.css'

/**
 * The technical drawing of a coat laid flat, with the measurement points the product gives
 * (A chest, B length, C sleeve, D shoulder width), as on the Product and SizeGuide boards.
 * Drawn in ink with madder dashes; it sits on pattern paper.
 */
export function CoatFlat({ points, label }: { points: readonly string[]; label: string }) {
  const has = (point: string) => points.includes(point)
  return (
    <svg
      viewBox="0 0 340 440"
      width="176"
      height="228"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      role="img"
      aria-label={label}
      focusable="false"
      className={styles.flat}
    >
      <path d="M146 34 C152 40 188 40 194 34 L232 52 C248 58 256 70 260 92 L284 262 L254 268 L238 140 L240 404 L100 404 L102 140 L86 268 L56 262 L80 92 C84 70 92 58 108 52 Z" />
      <path d="M146 34 L136 46 L128 74 L142 78 L166 132 L170 404" />
      <path d="M194 34 L204 46 L212 74 L198 78 L172 132" />
      <path d="M112 262 L150 262 L152 312 L114 312 Z" />
      <path d="M188 262 L226 262 L228 312 L190 312 Z" />
      <g className={styles.flatLines} strokeDasharray="5 5">
        {has('A') ? <path d="M104 150 L236 150" /> : null}
        {has('B') ? <path d="M308 34 L308 404" /> : null}
        {has('C') ? <path d="M262 60 L292 254" /> : null}
        {has('D') ? <path d="M108 52 L108 18 L232 18 L232 52" /> : null}
      </g>
      <g className={styles.flatMarkers}>
        {has('A') ? <circle cx="170" cy="150" r="15" /> : null}
        {has('B') ? <circle cx="308" cy="220" r="15" /> : null}
        {has('C') ? <circle cx="277" cy="157" r="15" /> : null}
        {has('D') ? <circle cx="170" cy="18" r="15" /> : null}
      </g>
      <g className={styles.flatLetters} stroke="none" fontSize="17" textAnchor="middle">
        {has('A') ? <text x="170" y="156">A</text> : null}
        {has('B') ? <text x="308" y="226">B</text> : null}
        {has('C') ? <text x="277" y="163">C</text> : null}
        {has('D') ? <text x="170" y="24">D</text> : null}
      </g>
    </svg>
  )
}
