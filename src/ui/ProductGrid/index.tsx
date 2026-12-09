import { Children, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import { DEFAULT_GRID_COLUMNS, cardImageSizes, type GridColumns } from '@/lib/product-display'
import styles from './ProductGrid.module.css'

export { cardImageSizes, type GridColumns }

export interface ProductGridProps {
  /** Product cards, editorial tiles the size of a card, and `ProductGridRow`s that span the grid. */
  children: ReactNode
  /** Columns on phones, tablets (768 px) and desktops (1080 px). Default 2 / 3 / 3. */
  columns?: Partial<GridColumns>
  /** Names the list for screen readers when the page has several ("Complete the look"). */
  label?: string
  className?: string
}

export interface ProductGridRowProps {
  children: ReactNode
  /** A class for the row's list item, for example to show it at some widths only. */
  className?: string
}

/** A full-width row inside the grid, such as the "Layered for evening" shop-the-look row. */
export function ProductGridRow({ children }: ProductGridRowProps) {
  return <>{children}</>
}

export interface ProductGridItemProps {
  children: ReactNode
  /** A class for the cell's list item, for example to show an editorial tile at some widths only. */
  className?: string
}

/** One cell the size of a card, when its list item needs a class of its own. */
export function ProductGridItem({ children }: ProductGridItemProps) {
  return <>{children}</>
}

function isRow(child: ReactNode): child is ReactElement<ProductGridRowProps> {
  return isValidElement(child) && child.type === ProductGridRow
}

function itemClass(child: ReactNode): string | undefined {
  if (!isValidElement<{ className?: string }>(child)) return undefined
  return child.type === ProductGridRow || child.type === ProductGridItem ? child.props.className : undefined
}

/**
 * The product grid, as a list so screen readers announce how many items it holds: two columns
 * on phones, three on tablets and three or four on desktops. Gaps are 12 / 28 px on phones and
 * 24 / 40 px from 768 px. Build the cards' image `sizes` with `cardImageSizes(columns)`.
 */
export function ProductGrid({ children, columns, label, className }: ProductGridProps) {
  const cols = { ...DEFAULT_GRID_COLUMNS, ...columns }
  const style = {
    '--cols-phone': cols.phone,
    '--cols-tablet': cols.tablet,
    '--cols-desktop': cols.desktop,
  } as CSSProperties
  return (
    // role="list" keeps the list semantics that Safari drops when list-style is none.
    <ul role="list" className={className ? `${styles.grid} ${className}` : styles.grid} style={style} aria-label={label}>
      {Children.toArray(children).map((child, index) => (
        <li
          key={isValidElement(child) && child.key != null ? child.key : index}
          className={[isRow(child) ? styles.row : styles.cell, itemClass(child)].filter(Boolean).join(' ')}
        >
          {child}
        </li>
      ))}
    </ul>
  )
}
