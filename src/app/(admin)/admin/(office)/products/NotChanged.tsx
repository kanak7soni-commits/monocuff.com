'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { countLabel } from '@/lib/admin-format'
import { outcomeLine, type ProductOutcome } from '@/lib/admin-result'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import styles from './products.module.css'

/** The products a change to several was refused for, each with the reason and a link to it. Focus moves here when it appears. */
export function NotChanged({ outcomes, onClose }: { outcomes: readonly ProductOutcome[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const told = useRef<readonly ProductOutcome[]>(null)
  useEffect(() => {
    // Not again as Back shows its page once more.
    if (told.current === outcomes) return
    const focus = () => {
      told.current = outcomes
      ref.current?.focus()
    }
    // The question it answers is still sliding away: until that has closed, nothing behind it takes the focus.
    const question = document.querySelector('dialog[open]')
    if (!question) return focus()
    question.addEventListener('close', focus, { once: true })
    return () => question.removeEventListener('close', focus)
  }, [outcomes])
  return (
    <div ref={ref} tabIndex={-1} role="alert" className={styles.notChanged}>
      <Notice tone="info">
        <p>{countLabel(outcomes.length, 'product was', 'products were')} not changed.</p>
        <ul>
          {outcomes.map((outcome) => (
            <li key={outcome.slug}>
              {outcomeLine(outcome)} <Link href={`/admin/products/${outcome.slug}`}>Open<span className="visually-hidden"> {outcome.name}</span></Link>
            </li>
          ))}
        </ul>
        <Button variant="text" onClick={onClose}>
          Close
        </Button>
      </Notice>
    </div>
  )
}
