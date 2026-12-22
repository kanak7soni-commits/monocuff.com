import type { ReactNode } from 'react'
import styles from './LinkedFrom.module.css'

export interface LinkedFromProps {
  /** Each place that links to it, with where to change it in the office. */
  places: readonly { label: string; officeHref: string }[]
  /** What the shop does with these links ("The shop will not show these links until you publish it again."). */
  children?: ReactNode
}

/**
 * What links to a product, page, story or category, each a link to change it there: in the dialogs
 * that take it off the shop, and in a page's own editor. Draws nothing while nothing links to it.
 */
export function LinkedFrom({ places, children }: LinkedFromProps) {
  const unique = places.filter((place, index) => places.findIndex((p) => p.label === place.label) === index)
  if (!unique.length) return null
  return (
    <div className={styles.linked}>
      <p className={styles.title}>Linked from</p>
      <ul className={styles.places}>
        {unique.map((place) => (
          <li key={place.label}>
            <a href={place.officeHref}>{place.label}</a>
          </li>
        ))}
      </ul>
      {children ? <p>{children}</p> : null}
    </div>
  )
}
