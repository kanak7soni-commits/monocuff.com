'use client'

import { useId } from 'react'
import {
  FIT_PREFERENCES,
  HEIGHT_BANDS,
  usualSizeOptions,
  type BodyCharts,
  type FitPreference,
  type SizeRecommendation,
} from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { useShopChoices } from '@/ui/ShopChoices'
import styles from './SizeGuideDrawer.module.css'

export interface SizeFinderState {
  heightBand: string
  usual: string
  fit: FitPreference
}

interface SizeFinderProps {
  system: SizeSystem
  sizes: readonly string[]
  state: SizeFinderState
  onState: (next: SizeFinderState) => void
  recommendation: SizeRecommendation | null
  /** Where the garment will fall, when it is long enough for the knee to be a guide. */
  length: string | null
  /** Ask for height only when it changes the advice (a length estimate). */
  askHeight: boolean
  onChoose?: (size: string) => void
  /** The live size charts (the usual sizes' equivalents); the starting ones when left out. */
  charts?: BodyCharts
}

/**
 * "Find your size" (SizeGuide board): height, the size the shopper usually wears and the fit
 * they like, then the recommendation with where the hem will fall and a button that chooses the
 * size in the buy box (a sold-out one offers Notify me there). The recommendation is a polite status, so
 * each change is read out.
 */
export function SizeFinder({ system, sizes, state, onState, recommendation, length, askHeight, onChoose, charts }: SizeFinderProps) {
  const id = useId()
  const { notify } = useShopChoices()
  const usual = usualSizeOptions(system, sizes, charts)

  return (
    <section aria-labelledby={`${id}-h`} className={`${styles.section} ${styles.ruled}`}>
      <h3 id={`${id}-h`} className={styles.h3}>
        Find your size
      </h3>

      {askHeight ? (
        <Field id={`${id}-height`} label="Your height" className={styles.height}>
          {(control) => (
            <Select {...control} value={state.heightBand} onChange={(event) => onState({ ...state, heightBand: event.target.value })}>
              {HEIGHT_BANDS.map((band) => (
                <option key={band.id} value={band.id}>
                  {band.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}

      <div className={styles.finderRow}>
        <div role="group" aria-labelledby={`${id}-usual`} className={styles.choice}>
          <span id={`${id}-usual`} className={styles.choiceLabel}>
            Your usual size
          </span>
          <div className={styles.segments} data-count={usual.length}>
            {usual.map((option) => (
              <button
                key={option.size}
                type="button"
                aria-pressed={state.usual === option.size}
                onClick={() => onState({ ...state, usual: option.size })}
                className={`${styles.segment} ${styles.usual}`}
              >
                <span className={/^\d+$/.test(option.size) ? 'num' : undefined}>{option.size}</span>
                {option.note ? <span className={styles.segmentNote}>{option.note}</span> : null}
              </button>
            ))}
          </div>
        </div>

        <div role="group" aria-labelledby={`${id}-fit`} className={styles.choice}>
          <span id={`${id}-fit`} className={styles.choiceLabel}>
            Preferred fit
          </span>
          <div className={styles.segments}>
            {FIT_PREFERENCES.map((fit) => (
              <button
                key={fit.value}
                type="button"
                aria-pressed={state.fit === fit.value}
                onClick={() => onState({ ...state, fit: fit.value })}
                className={styles.segment}
              >
                {fit.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={styles.advice}>
        <div role="status" className={styles.adviceText}>
          {recommendation ? (
            <>
              <b className={styles.adviceTitle}>{recommendation.title}</b>
              {recommendation.soldOut && notify && onChoose ? <span>To be notified when it is back in stock, please choose this size.</span> : null}
              {recommendation.otherColour ? <span>Please choose another colour.</span> : null}
              {length ? <span>{length}</span> : null}
            </>
          ) : (
            <b className={styles.adviceTitle}>This colour is sold out in all sizes.</b>
          )}
        </div>
        {recommendation && !recommendation.otherColour && onChoose ? (
          <Button onClick={() => onChoose(recommendation.size)} className={styles.adviceButton}>
            Choose size {recommendation.size}
          </Button>
        ) : null}
      </div>
    </section>
  )
}
