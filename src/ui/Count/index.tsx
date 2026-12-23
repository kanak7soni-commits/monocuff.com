import { Measure } from '@/ui/Typeset/Measure'

/**
 * A whole number as India groups it ("1,04,250"), its digits of one width, which line up in a column. The
 * comma keeps its own width: as wide as a digit it would print as "1 , 250" (DESIGN.md §5.2).
 */
export function Count({ n }: { n: number }) {
  return <Measure value={n.toLocaleString('en-IN')} />
}
