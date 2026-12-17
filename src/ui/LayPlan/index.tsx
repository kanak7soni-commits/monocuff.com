import styles from './LayPlan.module.css'

export interface LayPlanProps {
  className?: string
}

/** A shirt's pieces, in centimetres on cloth 150 cm wide, as a size M is laid out for cutting. */
const PIECES = {
  back: 'M2 12 C10 12 18 8 20 2 L72 2 C80 8 84 20 84 33 C84 46 80 58 72 64 L20 64 C18 58 10 54 2 54 Z',
  frontLeft: 'M2 72 C12 72 18 70 20 66 L70 66 C76 70 80 76 82 84 L82 100 L10 100 C10 94 7 90 2 89 Z',
  frontRight: 'M2 130 C12 130 18 132 20 136 L70 136 C76 132 80 126 82 118 L82 102 L10 102 C10 108 7 112 2 113 Z',
  sleeves: 'M88 4 C80 14 80 36 88 46 L150 38 L150 12 Z M150 50 C158 60 158 82 150 92 L88 84 L88 58 Z',
  yokes: 'M86 98 C100 95 128 95 142 98 L142 108 C128 105 100 105 86 108 Z M86 114 C100 111 128 111 142 114 L142 124 C128 121 100 121 86 124 Z',
  cuffs: [2, 11, 20, 29].map((y) => `M154 ${y} L181 ${y} L181 ${y + 5} Q181 ${y + 7} 179 ${y + 7} L156 ${y + 7} Q154 ${y + 7} 154 ${y + 5} Z`).join(' '),
  collars: 'M152 49 L156 40 L184 40 L188 49 Z M152 60 L156 51 L184 51 L188 60 Z',
  bands: 'M155 64 L185 64 Q188 66.5 185 69 L155 69 Q152 66.5 155 64 Z M155 72 L185 72 Q188 74.5 185 77 L155 77 Q152 74.5 155 72 Z',
  pocket: 'M156 82 L170 82 L170 94 L163 98 L156 94 Z',
}

/** The grain of each large piece: a line with an arrowhead at each end, along the cloth's length. */
const GRAIN = [
  [14, 33, 66],
  [24, 84, 66],
  [24, 118, 66],
  [100, 25, 140],
  [100, 71, 140],
]
  .map(([x0, y, x1]) => `M${x0} ${y} L${x1} ${y} M${x0! + 3} ${y! - 1.6} L${x0} ${y} L${x0! + 3} ${y! + 1.6} M${x1! - 3} ${y! - 1.6} L${x1} ${y} L${x1! - 3} ${y! + 1.6}`)
  .join(' ')

/** Notches, the back's box pleat and the fronts' button and buttonhole marks. */
const MARKS = [
  'M2 29 L5 29 M2 37 L5 37',
  [18, 30, 42, 54, 66].map((x) => `M${x} 97 L${x + 4} 97`).join(' '),
  [20, 32, 44, 56, 68].map((x) => `M${x + 1.5} 104.5 L${x + 2.5} 105.5 M${x + 2.5} 104.5 L${x + 1.5} 105.5`).join(' '),
  'M119 4.5 L119 7.5 M119 84.5 L119 87.5 M170 40 L170 43 M170 64 L170 66.5',
].join(' ')

/**
 * The making band's drawing (DESIGN.md §7, design/brand/motifs.md): the cutting room's lay plan, a
 * shirt's pieces nested on the cloth as they are cut (the back, two fronts, two sleeves, the yokes,
 * four cuff pieces, the collars and their bands, and the pocket), between the cloth's two selvedges,
 * outlined in pencil with their grain lines, notches and button marks. It sits on marker paper, whose
 * dot grid is the paper's own (PatternPaper), and carries no words. Lines keep one weight at any size.
 */
export function LayPlan({ className }: LayPlanProps) {
  return (
    <svg
      viewBox="-4 -6 196 162"
      className={className ? `${styles.plan} ${className}` : styles.plan}
      role="img"
      aria-label="Drawing of a shirt’s pattern pieces laid out on cloth for cutting: the back, two fronts, two sleeves, the yokes, the cuffs, the collars and the pocket"
      focusable="false"
    >
      {/* The cloth's selvedges, and the ends of the lay. */}
      <path className={styles.selvedge} d="M-4 0 L192 0 M-4 150 L192 150" />
      <path className={styles.end} d="M0 0 L0 150 M188 0 L188 150" />
      <path className={styles.piece} d={Object.values(PIECES).join(' ')} />
      <path className={styles.grain} d={GRAIN} />
      <path className={styles.mark} d={MARKS} />
    </svg>
  )
}
