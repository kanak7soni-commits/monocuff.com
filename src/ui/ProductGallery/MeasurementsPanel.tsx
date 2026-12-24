import type { ReactNode } from 'react'
import type { GarmentMeasurement } from '@/lib/size-chart'
import { ONE_SIZE } from '@/lib/sizes'
import { Typeset } from '@/ui/Typeset'
import { Measure } from '@/ui/Typeset/Measure'
import styles from './ProductGallery.module.css'

export interface MeasurementsPanelProps {
  /** The size measured ("S"): usually the size the model wears or the size chosen. */
  size: string
  /** The garment's measurements in cm (`product.details.measurements`). */
  measurements: readonly GarmentMeasurement[]
  /** Under the list: a link or button to the size guide ("View the size guide"). */
  action?: ReactNode
}

/**
 * "Measurements, size S": the garment laid flat, against the letters on its technical drawing.
 * Pass it to `ProductGallery` as `flatAside` so it sits beside the drawing (Product board).
 */
export function MeasurementsPanel({ size, measurements, action }: MeasurementsPanelProps) {
  const rows = measurements.filter((m) => m.bySize[size] != null)
  if (!rows.length) return null
  return (
    <div className={styles.measure}>
      <p className={styles.measureTitle}>{size === ONE_SIZE ? 'Measurements' : `Measurements, size ${size}`}</p>
      <dl className={styles.measureList}>
        {rows.map((m) => (
          <div key={m.point} className={styles.measureRow}>
            <dt className={styles.measurePoint}>{m.point}</dt>
            <dd>
              <Typeset text={m.label} />
            </dd>
            <dd className={styles.measureValue}>
              <Measure value={m.bySize[size]} /> cm
            </dd>
          </div>
        ))}
      </dl>
      {action ? <div className={styles.measureAction}>{action}</div> : null}
    </div>
  )
}
