import styles from './SizeGuideDrawer.module.css'

/**
 * The technical drawing of a shirt laid flat, with the measurement points the product gives
 * (A chest, B length, C sleeve, D shoulder), drawn to the same frame and points as each product's
 * own drawing (public/images/products/<slug>/flat.svg, from scripts/shirtgen). Drawn in ink with
 * dashed measures; it sits on pattern paper.
 */
export function ShirtFlat({ points, label }: { points: readonly string[]; label: string }) {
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
      {/* Body and sleeves: shoulders, sleeves out to the cuffs, side seams and the curved hem. */}
      <path d="M134 116 L90 128 L4 300 L32 312 L80 200 L82 309 C86 330 114 346 157 349 C200 346 228 330 232 309 L234 200 L282 312 L310 300 L224 128 L180 116" />
      {/* Collar: the stand behind, and the two points over the placket. */}
      <path d="M134 116 C146 109 168 109 180 116 L178 150 L157 135 L136 150 Z" />
      <path d="M157 135 L157 143" />
      {/* Placket and cuffs. */}
      <path d="M153.7 143 L153.7 346 M160.3 143 L160.3 346" />
      <path d="M274 296 L302 284 M40 296 L12 284" />
      <g className={styles.flatLines} strokeDasharray="5 5">
        {has('A') ? <path d="M80 199.5 L234 199.5" /> : null}
        {has('B') ? <path d="M326 116 L326 349" /> : null}
        {has('C') ? <path d="M234 128 L306 288" /> : null}
        {has('D') ? <path d="M90 128 L90 97.8 L224 97.8 L224 128" /> : null}
      </g>
      <g className={styles.flatMarkers}>
        {has('A') ? <circle cx="157" cy="199.5" r="15" /> : null}
        {has('B') ? <circle cx="326" cy="232" r="13" /> : null}
        {has('C') ? <circle cx="270" cy="208" r="15" /> : null}
        {has('D') ? <circle cx="157" cy="97.8" r="15" /> : null}
      </g>
      <g className={styles.flatLetters} stroke="none" fontSize="17" textAnchor="middle">
        {has('A') ? <text x="157" y="205.5">A</text> : null}
        {has('B') ? <text x="326" y="238">B</text> : null}
        {has('C') ? <text x="270" y="214">C</text> : null}
        {has('D') ? <text x="157" y="103.8">D</text> : null}
      </g>
    </svg>
  )
}
