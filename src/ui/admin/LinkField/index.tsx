'use client'

import { useId, useState } from 'react'
import type { FactOption, FactValues } from '@/lib/site/facts'
import { addressProblem } from '@/lib/site/links'
import { addressReading, hintWithReading, onTheShop } from '@/ui/admin/FactsMenu'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import styles from './LinkField.module.css'

export { addressProblem }

export interface LinkValue {
  label: string
  href: string
}

export interface LinkFieldProps {
  /** What the link is, as the group's name: "Link", "Button", "Sale". */
  legend: string
  /** For a form sent as fields: the inputs are named `${name}.label` and `${name}.href`. */
  name?: string
  /** Controlled: the link now, and `onChange` with the new one. */
  value?: LinkValue
  onChange?: (next: LinkValue) => void
  /** Uncontrolled: the link to start from. */
  defaultValue?: LinkValue
  /** Every address that answers on the shop (editorContext().paths), for suggestions and the check. */
  paths: readonly string[]
  /** The server's problems with each part. */
  errors?: { label?: string; href?: string }
  /** The words' limit (32 for the announcement's link, 60 for a button). */
  labelMax?: number
  /** A line under the words ("Say where it goes: Shop Oxford shirts"). */
  labelHint?: string
  /** Only the address (a link whose words are fixed elsewhere). */
  addressOnly?: boolean
  /**
   * The line under the address: which addresses the shop can open. `null` leaves it out, for a long
   * list of links whose section says it once (Site, Menus and footer).
   */
  addressHint?: string | null
  /**
   * The facts with their values now (editorContext().facts): words or an address holding a fact
   * ("About {{name}}", "{{whatsappHref}}") then say under them what the shop shows ("On the shop:
   * About Stitchford", "WhatsApp address: https://wa.me/…").
   */
  facts?: readonly FactOption[]
}

const ADDRESS_HINT =
  'A page of this site, such as /help/returns, or a full address starting https://, tel: or mailto:. An address written as a fact, such as the WhatsApp address, follows Settings, Contact and legal.'

/**
 * A link's words and address. The address suggests the pages of the site as it is typed (a
 * datalist: the browser's own list, usable with the keyboard), and says at once when a site address
 * has no page or an address is not one the shop can open (site addresses, https://, tel:, mailto:).
 * Problems are announced beside the field; the server's own check, on saving, wins.
 */
export function LinkField({ legend, name, value, onChange, defaultValue, paths, errors, labelMax = 60, labelHint, addressOnly = false, addressHint = ADDRESS_HINT, facts }: LinkFieldProps) {
  const id = useId()
  const [local, setLocal] = useState<LinkValue>(value ?? defaultValue ?? { label: '', href: '' })
  const current = value ?? local
  const [checked, setChecked] = useState<string | null>(null)
  const set = (next: LinkValue) => {
    if (!value) setLocal(next)
    onChange?.(next)
  }
  const hrefProblem = errors?.href ?? checked
  const values = facts ? (Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues) : null
  const labelReading = values ? onTheShop(current.label, values) : null
  const hrefReading = facts ? addressReading(current.href, facts) : null

  return (
    <fieldset className={styles.link}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={addressOnly ? undefined : styles.pair}>
        {addressOnly ? null : (
          <Field id={`${id}-label`} label="Words" hint={hintWithReading(labelHint, labelReading)} error={errors?.label}>
            {(p) => <TextInput {...p} name={name ? `${name}.label` : undefined} value={current.label} maxLength={labelMax} onChange={(e) => set({ ...current, label: e.target.value })} />}
          </Field>
        )}
        <Field id={`${id}-href`} label="Address" hint={hintWithReading(addressHint, hrefReading)} error={hrefProblem ?? undefined}>
          {(p) => (
            <TextInput
              {...p}
              name={name ? `${name}.href` : undefined}
              value={current.href}
              list={`${id}-paths`}
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => {
                set({ ...current, href: e.target.value })
                if (checked) setChecked(addressProblem(e.target.value, paths))
              }}
              onBlur={(e) => setChecked(addressProblem(e.target.value, paths))}
            />
          )}
        </Field>
      </div>
      <datalist id={`${id}-paths`}>
        {paths.map((path) => (
          <option key={path} value={path} />
        ))}
      </datalist>
    </fieldset>
  )
}
