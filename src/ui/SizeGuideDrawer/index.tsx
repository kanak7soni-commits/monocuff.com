'use client'

import Link from 'next/link'
import { useId, useState } from 'react'
import {
  bodyMeasureNotes,
  defaultHeightBand,
  defaultUnit,
  garmentLength,
  hasSizeFinder,
  HEIGHT_BANDS,
  lengthNote,
  measurePointNote,
  modelNote,
  recommendSize,
  sizeGuideTable,
  type BodyCharts,
  type GarmentMeasurement,
  type Unit,
} from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import { Drawer } from '@/ui/Drawer'
import { PatternPaper } from '@/ui/PatternPaper'
import { CoatFlat } from './CoatFlat'
import { SizeFinder, type SizeFinderState } from './SizeFinder'
import styles from './SizeGuideDrawer.module.css'

export type { GarmentMeasurement }

/** Where to ask and what alterations cost, as the guide states them (the store's live settings). */
export interface SizeHelp {
  /** Client services on WhatsApp ("Chat with a client advisor on WhatsApp"). */
  whatsappHref: string
  /** Days after delivery that sleeve and hem alterations are complimentary. */
  alterationDays: number
  /**
   * The size charts as edited in the office (Catalogue, Size guide; `getSizeCharts()`): the chart,
   * the size finder and the lines under the size buttons follow them. The starting charts when left out.
   */
  charts?: BodyCharts
}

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
  /**
   * Live stock by size for the colour shown. The size finder then never recommends a sold-out
   * size and says when one is low; without it every size counts as available.
   */
  stock?: Readonly<Record<string, number>> | null
  /**
   * Chooses the recommended size in the buy box ("Choose size S"); the drawer then closes. The
   * button is left out when this is not given.
   */
  onChoose?: (size: string) => void
  /** From the server parent's settings (`getSettings()`). */
  help: SizeHelp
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
  stock,
  onChoose,
  help,
}: SizeGuideDrawerProps) {
  const id = useId()
  const [unit, setUnit] = useState<Unit>(() => defaultUnit(system))
  const table = sizeGuideTable({ system, sizes, measurements, unit, garment, charts: help.charts })
  const order = sizes?.length ? [...sizes] : (table?.rows.map((row) => row.size) ?? [])

  // Find your size: the size usually worn starts at the size chosen, else the model's.
  const [finder, setFinder] = useState<SizeFinderState>(() => ({
    heightBand: defaultHeightBand(system).id,
    usual: [selected, model?.size].find((size) => size && order.includes(size)) ?? order[Math.floor((order.length - 1) / 2)] ?? '',
    fit: 'regular',
  }))
  // Each time the guide opens, start from the size chosen in the buy box since it was last open.
  const [shown, setShown] = useState(open)
  if (open !== shown) {
    setShown(open)
    if (open && selected && order.includes(selected) && selected !== finder.usual) setFinder({ ...finder, usual: selected })
  }
  const showFinder = hasSizeFinder(system, order)
  const recommendation = showFinder ? recommendSize({ sizes: order, usual: finder.usual, fit: finder.fit, stock }) : null
  const length = garmentLength(measurements)
  const middle = order[Math.floor((order.length - 1) / 2)]
  const lengthFor = (size: string | undefined, heightCm: number) => {
    const cm = size ? length?.bySize[size] : undefined
    return cm == null ? null : lengthNote({ lengthCm: cm, heightCm, unit })
  }
  // Height is asked for only where it changes the advice: a piece long enough for the knee to be a guide.
  const askHeight = showFinder && lengthFor(middle, defaultHeightBand(system).cm) !== null
  const band = HEIGHT_BANDS.find((b) => b.id === finder.heightBand) ?? defaultHeightBand(system)
  const fall = askHeight && recommendation ? lengthFor(recommendation.size, band.cm) : null
  // The row marked in the chart: the size chosen in the buy box, else the one recommended.
  const marked = selected ?? recommendation?.size ?? null

  function choose(size: string) {
    onChoose?.(size)
    onClose()
  }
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
      closeStyle="outlined"
      className={styles.drawer}
      headerClassName={styles.header}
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
                    const current = row.size === marked
                    return (
                      <tr key={row.size} className={current ? styles.current : undefined}>
                        <th scope="row" className={styles.sticky}>
                          <Figures text={row.cells[0] ?? row.size} />
                          {current ? (
                            <span className="visually-hidden">{selected ? ' (your size)' : ' (recommended)'}</span>
                          ) : null}
                        </th>
                        {row.cells.slice(1).map((cell, index) => (
                          <td key={index} className={startsGroup(table, index + 1) ? styles.groupStart : undefined}>
                            <Figures text={cell} />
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

        {showFinder ? (
          <SizeFinder
            system={system}
            sizes={order}
            state={finder}
            onState={setFinder}
            recommendation={recommendation}
            length={fall}
            askHeight={askHeight}
            onChoose={onChoose ? choose : undefined}
            alterationDays={help.alterationDays}
            charts={help.charts}
          />
        ) : null}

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
                      {points.map((p) => {
                        const note = measurePointNote(p.label)
                        return (
                          <div key={p.point} className={styles.pointRow}>
                            <dt className={styles.point}>{p.point}</dt>
                            <dd>
                              {note ? (
                                <>
                                  <b className={styles.term}>{note.name}:</b> {note.text}
                                </>
                              ) : (
                                p.label
                              )}
                            </dd>
                          </div>
                        )
                      })}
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
          Still unsure? <a href={help.whatsappHref}>Chat with a client advisor on WhatsApp</a>, or{' '}
          <Link href="/services/fittings">book a video fitting</Link>.
        </p>
      </div>
    </Drawer>
  )
}

/**
 * Tabular figures for the digits only (DESIGN.md §5.2): "7.5", "33½" and "36–38" keep a
 * proportional point, fraction and dash, so they do not print as "7 . 5".
 */
function Figures({ text }: { text: string }) {
  if (/^\d+$/.test(text)) return <span className="num">{text}</span>
  return (
    <>
      {text.split(/(\d+)/).map((part, index) =>
        /^\d+$/.test(part) ? (
          <span key={index} className="num">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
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
