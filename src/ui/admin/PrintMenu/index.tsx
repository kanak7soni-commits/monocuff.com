'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { Icon } from '@/ui/Icon'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from './PrintMenu.module.css'

/** "Print" on an order: the papers that can be printed for it now, each a page of its own. Closes on Esc, on a press elsewhere, and once one is opened. */
export function PrintMenu({ papers }: { papers: readonly { label: string; href: string }[] }) {
  const menu = useRef<HTMLDetailsElement>(null)

  function close() {
    if (menu.current) menu.current.open = false
  }
  useWhenHidden(close)

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])

  return (
    <details
      ref={menu}
      className={styles.menu}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        close()
        menu.current?.querySelector('summary')?.focus()
      }}
    >
      <summary className={styles.button}>
        Print
        <Icon name="chevron-down" size={16} />
      </summary>
      <ul className={styles.papers}>
        {papers.map((paper) => (
          <li key={paper.href}>
            <Link href={paper.href} prefetch={false} className={styles.paper}>
              {paper.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  )
}
