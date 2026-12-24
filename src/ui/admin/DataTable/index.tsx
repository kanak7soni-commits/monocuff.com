import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import { hrefWith, type SearchParamsRecord, type SortDirection, type SortState } from '@/lib/admin-query'
import styles from './DataTable.module.css'

export interface DataTableColumn<Row> {
  /** Unique within the table. */
  key: string
  /** The column's heading: "Order", "Placed", "Total". Also the cell's label on phones. */
  header: string
  /** What the cell shows. */
  cell: (row: Row) => ReactNode
  /** Makes the heading a sort link: the value of `?sort=` for this column. */
  sort?: string
  /** The direction the first press sorts in (default 'asc'; dates and amounts usually 'desc'). */
  firstDir?: SortDirection
  /** `end` for amounts and counts (right-aligned, heading too). */
  align?: 'start' | 'end'
  /** A width on wide screens ("9rem", "12%"). */
  width?: string
  /**
   * Phones (below 768 px) stack each row. `title`: on the row's first line (the row's name, a
   * status chip). `start`: before the title on that line (a tick box). `line` (default): its own line with the heading as a label. `hide`: left out
   * on phones (still in the table for wider screens).
   */
  phone?: 'title' | 'start' | 'line' | 'hide'
  /** `hide`: left out on tablets and small computers (768 to 1199 px), where a table of many columns has too little room. */
  narrow?: 'hide'
}

export interface DataTableProps<Row> {
  /** Names the table for screen readers ("Orders to pack"). */
  caption: string
  /** Shows the caption above the table as a small heading. */
  showCaption?: boolean
  columns: readonly DataTableColumn<Row>[]
  rows: readonly Row[]
  rowKey: (row: Row) => string | number
  /** The column whose cell names the row (a row header); default the first. */
  rowHeader?: string
  /** Sortable headings link to `path` with the current parameters (filters kept, back to page 1). */
  sort?: { state: SortState | null; path: string; params: SearchParamsRecord }
  /** Shown in place of the rows when there are none: "No orders match these filters." and a way out. */
  empty?: ReactNode
  /** Marks a row that is not current (a cancelled order, a deactivated account) in muted ink. */
  isMuted?: (row: Row) => boolean
  className?: string
}

function SortMark({ dir }: { dir: SortDirection | null }) {
  return (
    <svg className={styles.sortMark} data-dir={dir ?? 'none'} width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" focusable="false">
      <path d="M1.5 5.5 5 2l3.5 3.5" className={styles.up} />
      <path d="M1.5 8.5 5 12l3.5-3.5" className={styles.down} />
    </svg>
  )
}

/**
 * The office's tables: hairline rows, a heading row that stays in view while the page scrolls
 * (from 1200 px), sortable headings that are plain links (the address holds the sort, so it works
 * without JavaScript and can be bookmarked), an empty state, and on phones each row stacked as a
 * short card-free block: its name and status on the first line, then each cell with its label. The
 * headings that sort stand in a line above the list there.
 *
 * Server Component: `cell` renders on the server, so pass rows from a Server Component.
 *
 *   <DataTable
 *     caption="Orders"
 *     rows={orders}
 *     rowKey={(o) => o.id}
 *     sort={{ state: sort, path: '/admin/orders', params }}
 *     columns={[
 *       { key: 'number', header: 'Order', cell: (o) => <Link href={`/admin/orders/${o.number}`}>{o.number}</Link>, phone: 'title' },
 *       { key: 'status', header: 'Status', cell: (o) => <StatusChip kind="order" status={o.status} />, phone: 'title' },
 *       { key: 'placed', header: 'Placed', sort: 'placed', firstDir: 'desc', cell: (o) => formatStamp(o.placedAt) },
 *       { key: 'total', header: 'Total', sort: 'total', firstDir: 'desc', align: 'end', cell: (o) => <Price amount={o.total} size="sm" /> },
 *     ]}
 *     empty={<>No orders match these filters. <Link href="/admin/orders">Clear filters</Link></>}
 *   />
 */
export function DataTable<Row>({ caption, showCaption = false, columns, rows, rowKey, rowHeader, sort, empty, isMuted, className }: DataTableProps<Row>) {
  const headerKey = rowHeader ?? columns[0]?.key
  return (
    <div className={className ? `${styles.wrap} ${className}` : styles.wrap}>
      {/* Explicit roles keep the table a table for screen readers when phones lay it out as blocks. */}
      <table className={styles.table} role="table" data-list="">
        <caption className={showCaption ? styles.caption : 'visually-hidden'}>{caption}</caption>
        <thead className={styles.head} role="rowgroup">
          <tr role="row">
            {columns.map((column) => {
              const active = column.sort && sort?.state && sort.state.key === column.sort ? sort.state.dir : null
              const next: SortDirection = active ? (active === 'asc' ? 'desc' : 'asc') : (column.firstDir ?? 'asc')
              return (
                <th
                  key={column.key}
                  scope="col"
                  role="columnheader"
                  data-phone={column.phone}
                  data-narrow={column.narrow}
                  className={column.align === 'end' ? styles.end : undefined}
                  style={column.width ? ({ '--column-width': column.width } as CSSProperties) : undefined}
                  aria-sort={column.sort ? (active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none') : undefined}
                >
                  {column.sort && sort ? (
                    <Link
                      href={hrefWith(sort.path, sort.params, { sort: column.sort, dir: next })}
                      className={styles.sortLink}
                      scroll={false}
                      prefetch={false}
                    >
                      {column.header}
                      <SortMark dir={active} />
                    </Link>
                  ) : (
                    column.header
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.length === 0 ? (
            <tr role="row" className={styles.emptyRow}>
              <td role="cell" colSpan={columns.length} className={styles.empty}>
                {empty ?? 'No results.'}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)} role="row" className={isMuted?.(row) ? styles.muted : undefined}>
                {columns.map((column) => {
                  const isHeader = column.key === headerKey
                  const Cell = isHeader ? 'th' : 'td'
                  const phone = column.phone ?? 'line'
                  return (
                    <Cell
                      key={column.key}
                      scope={isHeader ? 'row' : undefined}
                      role={isHeader ? 'rowheader' : 'cell'}
                      data-phone={phone}
                      data-narrow={column.narrow}
                      className={[styles.cell, column.align === 'end' ? styles.end : null, isHeader ? styles.rowHeader : null].filter(Boolean).join(' ')}
                    >
                      {phone === 'line' ? (
                        <span className={styles.label} aria-hidden="true">
                          {column.header}
                        </span>
                      ) : null}
                      <span className={styles.value}>{column.cell(row)}</span>
                    </Cell>
                  )
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
