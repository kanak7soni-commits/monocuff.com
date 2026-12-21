import { FLAT_HEIGHT, FLAT_OUTLINE, FLAT_WIDTH, MEASURE_ORDER, MEASURES, TAPE, TAPE_END, tapeTicks, tickPath } from '@/lib/drawings/shirt-flat'
import styles from './SizeGuideDrawer.module.css'

/**
 * The shirt laid flat with the measurement points the product gives (A chest, B length, C sleeve,
 * D shoulder), drawn to the same frame and points as each product's own drawing
 * (public/images/products/<slug>/flat.svg, from scripts/shirtgen), with the tape laid across the
 * chest at A (STITCHFORD.md §2.6). The geometry is src/lib/drawings/shirt-flat.ts, which also draws the
 * help page's copy of it. Drawn in ink with dashed measures; it sits on marker paper.
 */
export function ShirtFlat({ points, label }: { points: readonly string[]; label: string }) {
  const shown = MEASURE_ORDER.filter((point) => points.includes(point))
  return (
    <svg
      viewBox={`0 0 ${FLAT_WIDTH} ${FLAT_HEIGHT}`}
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
      <path d={FLAT_OUTLINE.body} />
      <path d={FLAT_OUTLINE.collar} />
      <path d={FLAT_OUTLINE.collarStand} />
      <path d={FLAT_OUTLINE.placket} />
      <path d={FLAT_OUTLINE.cuffs} />
      <g className={styles.flatLines} strokeDasharray="5 5">
        {shown.map((point) => (
          <path key={point} d={MEASURES[point].line} />
        ))}
      </g>
      {shown.includes('A') ? (
        // The tape across the chest, from its metal end at the armpit, a tick every 5 cm.
        <g className={styles.tape} strokeWidth="1.1">
          <path d={`M${TAPE.x0} ${TAPE.y0} L${TAPE.x1} ${TAPE.y0} L${TAPE.x1} ${TAPE.y1} L${TAPE.x0} ${TAPE.y1} Z`} className={styles.tapeBody} />
          <path d={TAPE_END} className={styles.tapeEnd} />
          {tapeTicks().map((tick) => (
            <path key={tick.x} d={tickPath(tick)} />
          ))}
        </g>
      ) : null}
      <g className={styles.flatMarkers}>
        {shown.map((point) => (
          <circle key={point} cx={MEASURES[point].marker.x} cy={MEASURES[point].marker.y} r={MEASURES[point].marker.r} />
        ))}
      </g>
      <g className={styles.flatLetters} stroke="none" fontSize="17" textAnchor="middle">
        {shown.map((point) => (
          <text key={point} x={MEASURES[point].letter.x} y={MEASURES[point].letter.y}>
            {point}
          </text>
        ))}
      </g>
    </svg>
  )
}
