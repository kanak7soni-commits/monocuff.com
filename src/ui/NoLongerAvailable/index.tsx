'use client'

import Image from 'next/image'
import { useState } from 'react'
import { cropStyle } from '@/lib/images'
import { NO_LONGER_AVAILABLE_HEADING } from '@/lib/no-longer-available'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { Typeset } from '@/ui/Typeset'
import { useSending } from '@/ui/useSending'
import styles from './NoLongerAvailable.module.css'

/*
 * The quiet "No longer available" group (spec/SIDES.md §13.1, §14; DESIGN.md §13 glossary): pieces
 * in a bag or a wishlist taken off the shop (archived, hidden, or their side turned off). They are
 * kept until the customer removes them, never counted or charged, and come back as ordinary lines
 * when they are on the shop again. Each row: a small photograph at 60%, the name and fabric in muted
 * ink, the colour (and size), and "Remove". No price, no quantity, no link to a page that is not
 * there. Used by the bag drawer, the bag page and the wishlist; with nothing in it, nothing is drawn.
 */

export interface UnavailableRow {
  key: string | number
  name: string
  /** The name with its colour, for the Remove button: "The Oxford Shirt in Pink". */
  title: string
  fabricLine: string
  /** "Sky, size M (40)" in a bag, the colour alone in a wishlist (null when none was saved). */
  detail: string | null
  image: { src: string; width: number; height: number; position?: string }
}

export interface NoLongerAvailableProps {
  id: string
  rows: UnavailableRow[]
  /** The sentence under the heading, already in the singular or plural. */
  sentence: string
  /** Removes one row; resolves to an error message, or null once it has gone. */
  onRemove: (row: UnavailableRow) => Promise<string | null>
  /** `h2` on the wishlist and the bag page, `h3` inside the bag drawer. */
  headingLevel?: 2 | 3
  /** `list`: one column (the bag). `grid`: one column on phones, two from 768 px, three from 1080 px (the wishlist). */
  layout?: 'list' | 'grid'
  /**
   * Said once by a screen reader when a line has just become unavailable in an open bag (§13.1):
   * null while there is nothing to say. Left out (the wishlist), there is no such region.
   */
  announcement?: string | null
  className?: string
}

/** "the Linen Shirt", for the Remove button's spoken name. */
function inSentence(name: string): string {
  return name.replace(/^The /, 'the ')
}

export function NoLongerAvailable({ id, rows, sentence, onRemove, headingLevel = 2, layout = 'list', announcement, className }: NoLongerAvailableProps) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2'
  return (
    <>
      {/* In the page before there is anything to say, so the sentence put in it is announced. */}
      {announcement !== undefined ? (
        <p role="status" className="visually-hidden">
          {announcement ?? ''}
        </p>
      ) : null}
      {rows.length ? (
        <section aria-labelledby={id} className={[styles.group, layout === 'grid' ? styles.grid : null, className].filter(Boolean).join(' ')}>
          <Heading id={id} className={styles.heading}>
            {NO_LONGER_AVAILABLE_HEADING}
          </Heading>
          <p className={styles.sentence}>{sentence}</p>
          <ul className={styles.rows}>
            {rows.map((row) => (
              <li key={row.key}>
                <Row row={row} onRemove={onRemove} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

function Row({ row, onRemove }: { row: UnavailableRow; onRemove: NoLongerAvailableProps['onRemove'] }) {
  const [pending, startSending] = useSending()
  const [error, setError] = useState<string | null>(null)

  function remove() {
    if (pending) return
    setError(null)
    startSending(async () => {
      try {
        const message = await onRemove(row)
        if (message) setError(message)
      } catch (error) {
        setError(oldPage(error) ?? 'Something went wrong. Please try again.')
      }
    })
  }

  return (
    <div className={styles.row} aria-busy={pending || undefined}>
      <Image src={row.image.src} style={cropStyle(row.image)} alt="" width={48} height={60} sizes="48px" className={styles.image} />
      <div className={styles.text}>
        <span className={styles.name}>
          <Typeset text={row.name} />
        </span>
        <span className={styles.fabric}>
          <Typeset text={row.fabricLine} />
        </span>
        {row.detail ? <span className={styles.detail}>{row.detail}</span> : null}
        <button type="button" className={styles.remove} aria-label={`Remove ${inSentence(row.title)}`} aria-disabled={pending || undefined} onClick={remove}>
          Remove
        </button>
        {error ? (
          <p role="alert" className={styles.error}>
            <Icon name="alert" size={16} strokeWidth={1.4} />
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
