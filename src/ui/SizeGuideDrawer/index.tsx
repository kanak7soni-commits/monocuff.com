'use client'

import Link from 'next/link'
import { useId, useState } from 'react'
import { facts } from '@/content/facts'
import {
  bodyMeasureNotes,
  defaultUnit,
  modelNote,
  sizeGuideTable,
  type GarmentMeasurement,
  type Unit,
} from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import { Drawer } from '@/ui/Drawer'
import { PatternPaper } from '@/ui/PatternPaper'
import { CoatFlat } from './CoatFlat'
import styles from './SizeGuideDrawer.module.css'

export type { GarmentMeasurement }

export interface SizeGuideDrawerProps {
  open: boolean
  onClose: () => void
  /** "The Ink Coat", shown under the title. */
  productName: string
  system: SizeSystem
  /** The product's sizes in order; the chart shows these rows. */
  sizes?: readonly string[]
  /** The garment's own measurements in cm (`product.details.measurements`). */
  measurements?: readonly GarmentMeasurement[] | null
  /** The size chosen in the buy box: its row is marked. */
  selected?: string | null
  /** The product's fit ("Relaxed through the body…"). */
  fitNote?: string | null
  /** The model's height and size (`product.details.model`). */
  model?: { heightCm: number; size: string } | null
  /** What the garment is called in "Coat, laid flat". Default "Garment". */
  garment?: string
}

/**
 * The size guide drawer, as on the SizeGuide board: the chart for the product's size system with
 * UK, India and EU equivalents, body measurements and the garment laid flat, in centimetres or
 * inches; the fit and the model's size; how to measure beside the technical drawing; and where
 * to ask. A bottom sheet on phones, a 760 px drawer from 768 px.
 */
export function SizeGuideDrawer({
  open,
  onClose,
  productName,
  system,
  sizes,
  measurements,
  selected,
  fitNote,
  model,
  garment = 'Garment',
}: SizeGuideDrawerProps) {
  const id = useId()
  const [unit, setUnit] = useState<Unit>(() => defaultUnit(system))
  const table = sizeGuideTable({ system, sizes, measurements, unit, garment })
  const points = (measurements ?? []).filter((m) => sizes?.some((s) => m.bySize[s] != null) ?? true)
  const notes = bodyMeasureNotes(system)
  const model_ = modelNote(model)
  const flatLabel = `Drawing of the ${garment.toLowerCase()} laid flat, marked ${points
    .map((p) => `${p.point} for ${p.label.split(/[,\s]/)[0]?.toLowerCase()}`)
    .join(', ')
    .replace(/, ([^,]*)$/, ' and $1')}`

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Size guide"
      subtitle={productName}
      side="bottom"
      width={760}
      closeLabel="Close the size guide"
      className={styles.drawer}
    >
      <div className={styles.content}>
        <section aria-labelledby={`${id}-measurements`} className={styles.section}>
          <div className={styles.sectionHead}>
            <h3 id={`${id}-measurements`} className={styles.h3}>
              Measurements
            </h3>
            {table ? (
              <div role="group" aria-label="Units" className={styles.units}>
                {(['cm', 'in'] as const).map((u) => (
                  <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)} className={styles.unit}>
                    {u}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {table ? (
            // The chart can be wider than a phone: it scrolls sideways with the size column kept in view.
            <div className={styles.scroller} role="region" aria-labelledby={`${id}-caption`} tabIndex={0}>
              <table className={styles.table}>
                <caption id={`${id}-caption`} className={styles.caption}>
                  {table.caption}
                </caption>
                <thead>
                  {table.groups ? (
                    <tr className={styles.groups}>
                      {table.groups.map((group, index) =>
                        group.label ? (
                          <th key={group.label} scope="colgroup" colSpan={group.span} className={styles.group}>
                            <span>{group.label}</span>
                          </th>
                        ) : (
                          <td key={`blank-${index}`} colSpan={group.span} className={styles.sticky} />
                        ),
                      )}
                    </tr>
                  ) : null}
                  <tr className={styles.heads}>
                    {table.columns.map((column, index) => (
                      <th
                        key={`${column.point ?? ''}${column.label}`}
                        scope="col"
                        className={[index === 0 ? styles.sticky : null, startsGroup(table, index) ? styles.groupStart : null]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {column.point ? <span className={styles.point}>{column.point} </span> : null}
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => {
                    const current = row.size === selected
                    return (
                      <tr key={row.size} className={current ? styles.current : undefined}>
                        <th scope="row" className={`${styles.sticky} num`}>
                          {row.cells[0]}
                          {current ? <span className="visually-hidden"> (your size)</span> : null}
                        </th>
                        {row.cells.slice(1).map((cell, index) => (
                          <td
                            key={index}
                            className={['num', startsGroup(table, index + 1) ? styles.groupStart : null].filter(Boolean).join(' ')}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={styles.note}>This piece is made in one size.</p>
          )}

          {fitNote || model_ ? (
            <div className={styles.notes}>
              {fitNote ? <p>{fitNote}</p> : null}
              {model_ ? <p className={styles.muted}>{model_}</p> : null}
            </div>
          ) : null}
        </section>

        {notes.length || points.length ? (
          <section aria-labelledby={`${id}-how`} className={`${styles.section} ${styles.ruled}`}>
            <h3 id={`${id}-how`} className={styles.h3}>
              How to measure
            </h3>
            <div className={points.length ? styles.how : undefined}>
              {points.length ? (
                <PatternPaper className={styles.paper}>
                  <CoatFlat points={points.map((p) => p.point)} label={flatLabel} />
                </PatternPaper>
              ) : null}
              <div className={styles.howText}>
                {points.length ? (
                  <div className={styles.block}>
                    <span className={styles.subhead}>{garment}, laid flat</span>
                    <dl className={styles.points}>
                      {points.map((p) => (
                        <div key={p.point} className={styles.pointRow}>
                          <dt className={styles.point}>{p.point}</dt>
                          <dd>{p.label}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : null}
                {notes.length ? (
                  <div className={styles.block}>
                    <span className={styles.subhead}>Body measurements</span>
                    <ul className={styles.list}>
                      {notes.map((n) => (
                        <li key={n.name}>
                          <b className={styles.term}>{n.name}:</b> {n.text}
                        </li>
                      ))}
                    </ul>
                    <span className={styles.muted}>Measure over light clothing, with the tape snug but not tight.</span>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        <p className={`${styles.unsure} ${styles.ruled}`}>
          Still unsure? <a href={facts.whatsappHref}>Chat with a client advisor on WhatsApp</a>, or{' '}
          <Link href="/services/fittings">book a video fitting</Link>.
        </p>
      </div>
    </Drawer>
  )
}

/** Whether a column opens a new group (a hairline gap before "Bust" and before "A Chest"). */
function startsGroup(table: NonNullable<ReturnType<typeof sizeGuideTable>>, index: number): boolean {
  if (!table.groups || index === 0) return false
  let edge = 0
  for (const group of table.groups) {
    if (index === edge && edge > 0) return true
    edge += group.span
  }
  return false
}
