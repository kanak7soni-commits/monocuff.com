'use client'

import { useId, useState } from 'react'
import { nameInSentence } from '@/lib/listing'
import {
  addedChart,
  bodyMeasureNotes,
  defaultHeightBand,
  defaultUnit,
  drawnPoints,
  garmentLength,
  hasSizeFinder,
  HEIGHT_BANDS,
  lengthNote,
  measurePointNote,
  modelNote,
  noteInUnit,
  recommendSize,
  sizeGuideTable,
  STARTING_BODY_CHARTS,
  type BodyCharts,
  type GarmentMeasurement,
  type Unit,
} from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import { Drawer } from '@/ui/Drawer'
import { PatternPaper } from '@/ui/PatternPaper'
import { useShopChoices } from '@/ui/ShopChoices'
import { Typeset } from '@/ui/Typeset'
import { Measure } from '@/ui/Typeset/Measure'
import { ShirtFlat } from './ShirtFlat'
import { SizeFinder, type SizeFinderState } from './SizeFinder'
import styles from './SizeGuideDrawer.module.css'

export type { GarmentMeasurement }

/** Where to ask about a size, as the guide states it (the store's live settings). */
export interface SizeHelp {
  /** Customer care on WhatsApp ("Chat with us on WhatsApp"); null while it is not offered, and the telephone takes its place. */
  whatsappHref: string | null
  phone: string
  phoneHref: string
  /**
   * The size charts as edited in the office (Catalogue, Size guide; `getSizeCharts()`): the chart,
   * the size finder and the lines under the size buttons follow them. The starting charts when left out.
   */
  charts?: BodyCharts
}

export interface SizeGuideDrawerProps {
  open: boolean
  /** Which opening it is (Drawer). */
  opening?: number
  onClose: () => void
  /** "The Oxford Shirt", shown under the title. */
  productName: string
  system: SizeSystem
  /** The product's sizes in order; the chart shows these rows. */
  sizes?: readonly string[]
  /** The garment's own measurements in cm (`product.details.measurements`). */
  measurements?: readonly GarmentMeasurement[] | null
  /** The size chosen in the buy box: its row is marked. */
  selected?: string | null
  /** The product's note on its room or fit, written in centimetres and read in the unit of the table ("5 to 9 cm bigger", "2 to 3½ inches bigger"). */
  fitNote?: string | null
  /** The garment is cut relaxed (`cutRelaxed`): the size finder then gives the usual size for a relaxed fit too. */
  relaxedCut?: boolean
  /** The model's height and size (`product.details.model`). */
  model?: { heightCm: number; size: string } | null
  /** What the garment is called in "Shirt measurements, laid flat". Default "Garment". */
  garment?: string
  /**
   * Live stock by size for the colour shown. The size finder then says when the size it recommends is
   * low or sold out, and what fits instead; without it every size counts as available.
   */
  stock?: Readonly<Record<string, number>> | null
  /** Those of `sizes` that the colour shown comes in; all of them when left out. */
  offered?: readonly string[]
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
  opening,
  onClose,
  productName,
  system,
  sizes,
  measurements,
  selected,
  fitNote,
  relaxedCut,
  model,
  garment = 'Garment',
  stock,
  offered,
  onChoose,
  help,
}: SizeGuideDrawerProps) {
  const id = useId()
  const [unit, setUnit] = useState<Unit>(() => defaultUnit(system))
  const table = sizeGuideTable({ system, sizes, measurements, unit, garment, charts: help.charts })
  const order = sizes?.length ? [...sizes] : (table?.rows.map((row) => row.size) ?? [])

  // Find your size: the size usually worn starts at the size chosen in the buy box, else the model's, else the
  // middle one. What the shopper answers here is kept from then on: a size chosen because the finder
  // recommended it, one down from the usual size, is not taken for the usual size when the guide opens again.
  const middle = order[Math.floor((order.length - 1) / 2)]
  const [answers, setAnswers] = useState<SizeFinderState | null>(null)
  const finder: SizeFinderState = answers ?? {
    heightBand: defaultHeightBand().id,
    usual: [selected, model?.size].find((size) => size && order.includes(size)) ?? middle ?? '',
    fit: 'regular',
  }
  const showFinder = hasSizeFinder(system, order)
  const { low } = useShopChoices()
  const recommendation = showFinder ? recommendSize({ sizes: order, usual: finder.usual, fit: finder.fit, relaxedCut, stock, offered, lowSize: low.size }) : null
  const length = garmentLength(measurements)
  const lengthFor = (size: string | undefined, heightCm: number) => {
    const cm = size ? length?.bySize[size] : undefined
    return cm == null ? null : lengthNote({ lengthCm: cm, heightCm, unit })
  }
  // Height is asked for only where it changes the advice: a piece long enough for the knee to be a guide.
  const askHeight = showFinder && lengthFor(middle, defaultHeightBand().cm) !== null
  const band = HEIGHT_BANDS.find((b) => b.id === finder.heightBand) ?? defaultHeightBand()
  const fall = askHeight && recommendation ? lengthFor(recommendation.size, band.cm) : null
  // The row marked in the chart: the size chosen in the buy box, else the one recommended.
  const marked = selected ?? recommendation?.size ?? null

  function choose(size: string) {
    setAnswers(finder)
    onChoose?.(size)
    onClose()
  }
  const own = (measurements ?? []).filter((m) => sizes?.some((s) => m.bySize[s] != null) ?? true)
  // A chart the owner added gives its columns the drawing's letters while the product has no measurements of its own.
  const chart = addedChart(system, help.charts ?? STARTING_BODY_CHARTS)
  const drawn = chart ? drawnPoints(chart) : []
  const points: { label: string; point: string }[] = own.length ? own : (chart?.columns ?? []).flatMap((column, index) => (drawn[index] ? [{ label: column.label, point: drawn[index] }] : []))
  const drawing = chart ? chart.drawing !== null : points.length > 0
  const notes = bodyMeasureNotes(system)
  const model_ = modelNote(model)
  // The tape lies across the chest when the product gives A (src/lib/drawings/shirt-flat.ts).
  const tape = points.some((p) => p.point === 'A') ? ' with a tape measure across the chest' : ''
  const letters = points
    .map((p) => `${p.point} for ${(own.length ? p.label.split(/[,\s]/)[0]! : p.label).toLowerCase()}`)
    .join(', ')
    .replace(/, ([^,]*)$/, ' and $1')
  const flatLabel = `Drawing of the ${nameInSentence(garment)} laid flat${tape}${letters ? `, marked ${letters}` : ''}`

  return (
    <Drawer
      open={open}
      opening={opening}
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
            {table?.measured ? (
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
                          <Measure value={row.cells[0] ?? row.size} />
                          {current ? (
                            <span className="visually-hidden">{selected ? ' (your size)' : ' (recommended)'}</span>
                          ) : null}
                        </th>
                        {row.cells.slice(1).map((cell, index) => (
                          <td key={index} className={startsGroup(table, index + 1) ? styles.groupStart : undefined}>
                            <Measure value={cell} />
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={styles.note}>This item is available in one size.</p>
          )}

          {fitNote || model_ ? (
            <div className={styles.notes}>
              {fitNote ? (
                <p>
                  <Typeset text={noteInUnit(fitNote, table?.measured === false ? 'cm' : unit)} />
                </p>
              ) : null}
              {model_ ? <p className={styles.muted}>{model_}</p> : null}
            </div>
          ) : null}
        </section>

        {showFinder ? (
          <SizeFinder
            system={system}
            sizes={order}
            state={finder}
            onState={setAnswers}
            recommendation={recommendation}
            length={fall}
            askHeight={askHeight}
            onChoose={onChoose ? choose : undefined}
            charts={help.charts}
          />
        ) : null}

        {notes.length || points.length || drawing || chart?.note ? (
          <section aria-labelledby={`${id}-how`} className={`${styles.section} ${styles.ruled}`}>
            <h3 id={`${id}-how`} className={styles.h3}>
              How to measure
            </h3>
            <div className={drawing ? styles.how : undefined}>
              {drawing ? (
                <PatternPaper className={styles.paper}>
                  <ShirtFlat points={points.map((p) => p.point)} label={flatLabel} />
                </PatternPaper>
              ) : null}
              <div className={styles.howText}>
                {chart?.note ? (
                  <p>
                    <Typeset text={chart.note} />
                  </p>
                ) : null}
                {points.length ? (
                  <div className={styles.block}>
                    <span className={styles.subhead}>{garment} measurements, laid flat</span>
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
                                <Typeset text={p.label} />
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
          Unsure of your size? Our customer care team will help you choose.{' '}
          {help.whatsappHref ? <a href={help.whatsappHref}>Chat with us on WhatsApp</a> : <a href={help.phoneHref}><Typeset text={`Call ${help.phone}`} /></a>}.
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
