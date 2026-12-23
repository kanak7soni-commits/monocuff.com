import { LAY_GRAIN_PATH, LAY_LENGTH, LAY_MARKS, LAY_PIECES, LAY_WIDTH } from '@/lib/drawings/lay-plan'
import styles from './LayPlan.module.css'

export interface LayPlanProps {
  className?: string
}

/**
 * The quality band's drawing (DESIGN.md §7, design/brand/motifs.md): the cutting room's lay plan, a
 * shirt's pieces nested on the fabric as they are cut (the back, two fronts, two sleeves, the yokes,
 * four cuff pieces, the collars and their bands, and the pocket), between the fabric's two selvedges,
 * outlined in pencil with their grain lines, notches and button marks; no two pieces meet
 * (src/lib/drawings/lay-plan.ts holds the geometry). It sits on marker paper, whose dot grid is the
 * paper's own (PatternPaper), and carries no words. Lines keep one weight at any size.
 */
export function LayPlan({ className }: LayPlanProps) {
  return (
    <svg
      viewBox={`-4 -6 ${LAY_LENGTH + 8} ${LAY_WIDTH + 12}`}
      className={className ? `${styles.plan} ${className}` : styles.plan}
      role="img"
      aria-label="Drawing of a shirt’s pattern pieces laid out on fabric for cutting: the back, two fronts, two sleeves, the yokes, the cuffs, the collars and the pocket"
      focusable="false"
    >
      {/* The fabric's selvedges, and the ends of the lay. */}
      <path className={styles.selvedge} d={`M-4 0 L${LAY_LENGTH + 4} 0 M-4 ${LAY_WIDTH} L${LAY_LENGTH + 4} ${LAY_WIDTH}`} />
      <path className={styles.end} d={`M0 0 L0 ${LAY_WIDTH} M${LAY_LENGTH} 0 L${LAY_LENGTH} ${LAY_WIDTH}`} />
      <path className={styles.piece} d={Object.values(LAY_PIECES).join(' ')} />
      <path className={styles.grain} d={LAY_GRAIN_PATH} />
      <path className={styles.mark} d={LAY_MARKS} />
    </svg>
  )
}
