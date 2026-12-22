import Link from 'next/link'
import { formatStamp } from '@/lib/admin-format'
import { STOCK_REASON_LABELS } from '@/lib/admin-products'
import type { StockMovementEntry } from '@/server/admin/stock'
import type { DataTableColumn } from '@/ui/admin/DataTable'
import styles from './stock.module.css'

/** The columns of a stock change: when, how many, the stock after it, why, by whom, and the note. */
export function movementColumns(now: Date): DataTableColumn<StockMovementEntry>[] {
  return [
    { key: 'when', header: 'When', phone: 'title', cell: (m) => formatStamp(m.createdAt, now) },
    {
      key: 'change',
      header: 'Change',
      align: 'end',
      phone: 'title',
      cell: (m) => (
        <span className={styles.change}>
          {m.delta > 0 ? '+' : '−'}
          <span className="num">{Math.abs(m.delta).toLocaleString('en-IN')}</span>
        </span>
      ),
    },
    { key: 'after', header: 'Stock after', align: 'end', cell: (m) => <span className="num">{m.stockAfter.toLocaleString('en-IN')}</span> },
    {
      key: 'why',
      header: 'Reason',
      cell: (m) => (
        <>
          {STOCK_REASON_LABELS[m.reason] ?? m.reason}
          {m.orderNumber ? (
            <>
              {', '}
              <Link href={`/admin/orders/${m.orderNumber}`}>order {m.orderNumber}</Link>
            </>
          ) : null}
          {m.returnNumber ? (
            <>
              {', '}
              <Link href={`/admin/returns/${m.returnNumber}`}>return {m.returnNumber}</Link>
            </>
          ) : null}
        </>
      ),
    },
    { key: 'by', header: 'By', cell: (m) => m.staff ?? (m.orderNumber ? 'Online order' : <span className={styles.muted}>Not recorded</span>) },
    { key: 'note', header: 'Note', cell: (m) => m.note ?? <span className={styles.muted}>None</span> },
  ]
}
