'use client'

import { useMemo, type ReactNode } from 'react'
import { plainText } from '@/content/text'
import { factToken, type FactGroup, type FactOption } from '@/lib/site/facts'
import { InsertMenu } from '@/ui/admin/InsertMenu'
import { Typeset } from '@/ui/Typeset'
import styles from './FactsMenu.module.css'

export { insertAtCursor } from '@/ui/admin/InsertMenu'
export { addressReading, onTheShop, readsDifferently, shopReading } from './reading'

/**
 * A field's hint with, under it, how the shop reads what is typed ("On the shop: Free returns
 * within 15 days.", "WhatsApp link address: https://wa.me/…"), from onTheShop or addressReading. Part of
 * the hint, so it is read out with the field.
 */
export function hintWithReading(hint: ReactNode, reading: string | null): ReactNode {
  if (!reading) return hint
  return (
    <>
      {hint ? <span>{hint}</span> : null}
      <span className={styles.reading}>
        <Typeset text={reading} />
      </span>
    </>
  )
}

export interface FactsMenuProps {
  /** Every fact with its value now (editorContext().facts). */
  facts: readonly FactOption[]
  /** The id of the input or textarea the fact goes into, at the cursor. */
  target: string
  /** Links ([label](address)) can be used in the field: the facts written as links are offered. */
  links?: boolean
  /** Told the fact inserted ("{{returnDays}}"), after the field has it. */
  onInsert?: (token: string) => void
  /** The button's words. */
  label?: string
}

const GROUP_ORDER: FactGroup[] = ['Policies', 'Service promises', 'Delivery', 'Contact', 'Store']

/**
 * "Insert from Settings": the store's live values (the return window, the express fee, the telephone…)
 * with what each is now, to put into the words where the cursor is, written {{returnDays}}. The
 * shop fills each in when the page is shown, so a policy changed in Settings changes every page
 * that states it. Opens a panel (a bottom sheet on phones) with a search; choosing a fact puts it
 * in the field and returns there. Facts written as links are offered only where links can go.
 */
export function FactsMenu({ facts, target, links = false, onInsert, label = 'Insert from Settings' }: FactsMenuProps) {
  const groups = useMemo(() => {
    const offered = facts.filter((f) => f.offered && (links || !f.link))
    return GROUP_ORDER.map((title) => ({
      title,
      // As customers read it: a fact written as a link shows its words.
      options: offered.filter((f) => f.group === title).map((f) => ({ label: f.label, value: plainText(f.value), description: f.description, token: factToken(f.name) })),
    })).filter((group) => group.options.length)
  }, [facts, links])
  return (
    <InsertMenu
      target={target}
      label={label}
      subtitle="Fees, delivery times, contact details and more. They update automatically wherever they are used."
      groups={groups}
      placeholder="For example return, express or telephone"
      onInsert={onInsert}
    />
  )
}
