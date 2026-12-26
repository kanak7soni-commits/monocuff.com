'use client'

import { useState } from 'react'
import { FACT_ROWS, LOOK_SLOTS } from '@/lib/admin-products'
import type { PickedProduct } from '@/server/admin/site/products'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { RepeatList } from '@/ui/admin/RepeatList'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import styles from './details.module.css'

type Errors = Record<string, string>

/** More facts for Product details, each with what it is ("Collar") and what it says ("Button-down"), in order. */
export function Facts({ id, initial, errors, onEdit }: { id: string; initial: { label: string; text: string }[]; errors: Errors; onEdit: () => void }) {
  const [facts, setFacts] = useState(initial)
  return (
    <RepeatList
      legend="More details"
      hint={`Up to ${FACT_ROWS} more lines for Product details, for example Collar: Button-down.`}
      items={facts}
      onChange={(next) => {
        setFacts(next)
        onEdit()
      }}
      itemLabel={(fact, index) => fact.label || `Detail ${index + 1}`}
      newItem={() => ({ label: '', text: '' })}
      addLabel="Add a detail"
      max={FACT_ROWS}
      grouped
      error={errors.facts}
      render={(fact, index, update) => (
        <div className={styles.grid}>
          <Field id={`${id}-fact-${index}-label`} label="Name" error={errors[`facts.${index}.label`]}>
            {(f) => <TextInput {...f} name={`facts.${index}.label`} value={fact.label} onChange={(e) => update({ ...fact, label: e.target.value })} maxLength={40} autoComplete="off" />}
          </Field>
          <Field id={`${id}-fact-${index}-text`} label="Detail" error={errors[`facts.${index}.text`]}>
            {(f) => <TextInput {...f} name={`facts.${index}.text`} value={fact.text} onChange={(e) => update({ ...fact, text: e.target.value })} maxLength={200} autoComplete="off" />}
          </Field>
        </div>
      )}
    />
  )
}

/** The problems with one list's products, by place. */
function problemsIn(errors: Errors, name: string): Errors {
  return Object.fromEntries(Object.entries(errors).flatMap(([field, message]) => (field.startsWith(`${name}.`) ? [[field.slice(name.length + 1), message]] : [])))
}

/** Complete the look and You may also like: the products staff choose, with their photographs, in order. */
export function RelatedProducts({ look: startLook, alsoLike: startAlso, result, errors, onEdit }: { look: PickedProduct[]; alsoLike: PickedProduct[]; result: unknown; errors: Errors; onEdit: () => void }) {
  const [look, setLook] = useState(startLook)
  const [alsoLike, setAlsoLike] = useState(startAlso)
  // The answer each list was last changed after: its problems were about the places before the change.
  const [changedAfter, setChangedAfter] = useState<{ look?: unknown; alsoLike?: unknown }>({})
  const itemErrors = (name: 'look' | 'alsoLike') => (result && changedAfter[name] === result ? {} : problemsIn(errors, name))
  const inShop = look.filter((p) => p.inShop && !p.hiddenWith).length
  return (
    <>
      <ProductPicker
        legend="Complete the look"
        hint={
          look.length && inShop < 2
            ? 'Not shown yet, because fewer than two of these products are in the shop.'
            : `Two to ${LOOK_SLOTS} products to wear with this one, in this order. Shown once two of them are in the shop.`
        }
        name="look"
        value={look}
        max={LOOK_SLOTS}
        itemErrors={itemErrors('look')}
        onChange={(next) => {
          setLook(next)
          setChangedAfter((now) => ({ ...now, look: result }))
          onEdit()
        }}
      />
      <ProductPicker
        legend="You may also like"
        hint={
          alsoLike.length
            ? 'These products are shown, in this order. Remove them all to have products chosen automatically.'
            : `Chosen automatically from the same category. To choose them yourself, add up to ${LOOK_SLOTS} products.`
        }
        name="alsoLike"
        value={alsoLike}
        max={LOOK_SLOTS}
        itemErrors={itemErrors('alsoLike')}
        onChange={(next) => {
          setAlsoLike(next)
          setChangedAfter((now) => ({ ...now, alsoLike: result }))
          onEdit()
        }}
      />
    </>
  )
}
