import { Fragment } from 'react'

/**
 * A measurement's figures: tabular digits (DESIGN.md §5.2), while the point of "47.5", the fraction
 * of "33½", the dash of "36–38" and the comma of "1,500" stay proportional, so they do not print as "47 . 5".
 */
export function Measure({ value }: { value: number | string | undefined }) {
  const text = String(value ?? '')
  return text.split(/(\d+)/).map((part, index) =>
    index % 2 ? (
      <span key={index} className="num">
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  )
}
