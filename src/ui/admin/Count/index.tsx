/**
 * A whole number as India groups it ("1,04,250"). Figures of one width, which line up in a column, are
 * for digits alone (DESIGN.md §5.2): they would set the comma as wide as a digit ("1 , 250").
 */
export function Count({ n }: { n: number }) {
  const text = n.toLocaleString('en-IN')
  return text.includes(',') ? <>{text}</> : <span className="num">{text}</span>
}
