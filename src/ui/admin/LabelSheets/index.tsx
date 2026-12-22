'use client'

import { useId, useSyncExternalStore, type ReactNode } from 'react'
import { store } from '@/theme/store'
import { Select } from '@/ui/Select'
import styles from './LabelSheets.module.css'

const SIZES = [
  { value: 'a4', label: 'Four to an A4 sheet' },
  { value: 'roll', label: 'One to a label, 100 × 150 mm' },
] as const
type Size = (typeof SIZES)[number]['value']

const listeners = new Set<() => void>()
/** What was chosen on this page, when the browser keeps nothing. */
let chosen: Size = 'a4'

function read(): Size {
  try {
    const kept = window.localStorage.getItem(store.storageKeys.labelSize)
    return SIZES.find((s) => s.value === kept)?.value ?? chosen
  } catch {
    return chosen
  }
}

function choose(size: Size) {
  chosen = size
  try {
    window.localStorage.setItem(store.storageKeys.labelSize, size)
  } catch {
    // Private browsing or blocked storage: the choice holds for this page.
  }
  listeners.forEach((tell) => tell())
}

function subscribe(tell: () => void) {
  listeners.add(tell)
  window.addEventListener('storage', tell)
  return () => {
    listeners.delete(tell)
    window.removeEventListener('storage', tell)
  }
}

const useLabelSize = () => useSyncExternalStore(subscribe, read, () => 'a4' as const)

/** The size address labels print at, chosen beside Print and remembered in this browser (localStorage, under store.storageKeys.labelSize). */
export function LabelSize() {
  const id = useId()
  return (
    <div className={styles.size}>
      <label htmlFor={id}>Label size</label>
      <Select id={id} value={useLabelSize()} onChange={(event) => choose(event.currentTarget.value as Size)}>
        {SIZES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </Select>
    </div>
  )
}

/** The labels, laid out for the size chosen (`data-size`: papers.module.css). */
export function LabelSheets({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={className} data-size={useLabelSize()}>
      {children}
    </div>
  )
}
