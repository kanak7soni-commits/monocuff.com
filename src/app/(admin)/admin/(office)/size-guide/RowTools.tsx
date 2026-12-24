'use client'

import { Icon } from '@/ui/Icon'
import styles from './size-guide.module.css'

export interface RowToolsProps {
  /** The size, "M", or "row 3" while it has none. */
  name: string
  index: number
  count: number
  onMove: (by: -1 | 1) => void
  onRemove: () => void
}

/** Up, down and remove, at the end of a size's row. */
export function RowTools({ name, index, count, onMove, onRemove }: RowToolsProps) {
  return (
    <td className={styles.rowTools}>
      <button type="button" data-act="up" className={styles.control} disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move size ${name} up`}>
        <Icon name="chevron-down" size={16} className={styles.up} />
      </button>
      <button type="button" data-act="down" className={styles.control} disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`Move size ${name} down`}>
        <Icon name="chevron-down" size={16} />
      </button>
      <button type="button" data-act="remove" className={styles.control} disabled={count <= 1} onClick={onRemove} aria-label={`Remove size ${name}`}>
        <Icon name="close" size={16} />
      </button>
    </td>
  )
}

/** Where the focus goes once a size has moved to this row (its `id`), or the one that was here has gone: the same button there, or the next that can be pressed. */
export function rowTool(id: string, act: 'up' | 'down' | 'remove'): () => HTMLElement | null {
  return () => {
    const row = document.getElementById(id)
    return row?.querySelector<HTMLElement>(`[data-act="${act}"]:enabled`) ?? row?.querySelector<HTMLElement>('[data-act]:enabled') ?? row?.querySelector('input') ?? null
  }
}
