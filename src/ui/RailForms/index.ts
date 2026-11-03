import type { CSSProperties } from 'react'
import { isBuilt, railFormKeys, type RailPlan } from '@/lib/rails'
import styles from './RailForms.module.css'

/*
 * The short-row rule's forms (spec/SIDES.md §7.1) as styles a rail puts on its own markup: the
 * section takes `railSection(plan)`, its heading block `railParts.head`, its list of cards
 * `railParts.cards` and, for New in's single form, the second photograph `railParts.feature`. The
 * plan comes from `railPlan()` (src/lib/rails.ts). A rail that is as built gets nothing, so its own
 * styles are untouched.
 */

export { railPlan, isBuilt, type RailPlan } from '@/lib/rails'

/** The section's class and the column counts its forms use. */
export function railSection(plan: RailPlan): { className: string | undefined; style: CSSProperties | undefined } {
  if (isBuilt(plan)) return { className: undefined, style: undefined }
  const className = [styles.formed, ...railFormKeys(plan).map((key) => styles[key])].filter(Boolean).join(' ')
  const style = {
    '--rail-grid-tablet': plan.kind === 'alsoLike' ? 2 : 3,
    '--rail-head-tablet': Math.max(plan.head.tablet, 1),
    '--rail-cards-tablet': Math.max(plan.cards.tablet, 1),
    '--rail-head-desktop': Math.max(plan.head.desktop, 1),
    '--rail-cards-desktop': Math.max(plan.cards.desktop, 1),
  } as CSSProperties
  return { className, style }
}

/** The classes of a rail's parts, used with `railSection`. */
export const railParts = { head: styles.head, cards: styles.cards, feature: styles.feature, featureImage: styles.featureImage, aside: styles.aside } as const
