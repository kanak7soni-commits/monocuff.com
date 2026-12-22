'use client'

import { useRouter } from 'next/navigation'
import { useId, type ReactNode } from 'react'
import { addDiscountAction, updateDiscountAction } from '@/app/actions/admin/discounts'
import { DISCOUNT_TYPES, discountEffect, MAX_ITEMS, MAX_PERCENT, namesItems, readDiscount, type DiscountFormValue } from '@/lib/admin-discounts'
import { countLabel } from '@/lib/admin-format'
import { discountLabel } from '@/lib/discounts'
import { formatINR } from '@/lib/money'
import type { DiscountOptions } from '@/server/admin/discounts'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Radio } from '@/ui/RadioCard'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { Typeset } from '@/ui/Typeset'
import styles from '../_catalogue/catalogue.module.css'
import own from './discounts.module.css'

export interface DiscountEditorProps {
  /** Null for a new discount. */
  id: number | null
  value: DiscountFormValue
  version: number
  options: DiscountOptions
  readOnly: string | null
}

type TextField = { [K in keyof DiscountFormValue]: DiscountFormValue[K] extends string ? K : never }[keyof DiscountFormValue]

/**
 * A discount code or an automatic offer: how customers get it, what it takes off, which items it
 * covers, its conditions and its dates. Under the form, what customers will read and one order
 * worked out with the products on sale now, so a slip (90% for 9%) is seen before it is saved.
 */
export function DiscountEditor({ id, value: stored, version, options, readOnly }: DiscountEditorProps) {
  const router = useRouter()
  const formId = useId()
  const adding = id === null
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const form = useAdminForm<SiteResult<{ id?: number }>>(adding ? addDiscountAction : updateDiscountAction, {
    onSuccess: (result) => {
      doc.saved(result)
      toast({ message: result.message ?? 'Discount saved.' })
      if (adding && result.id) router.replace(`/admin/discounts/${result.id}`)
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const { errors } = form
  const set = <K extends keyof DiscountFormValue>(key: K, next: DiscountFormValue[K]) => setValue((v) => ({ ...v, [key]: next }))
  const isCode = value.kind === 'code'
  const type = DISCOUNT_TYPES.find((t) => t.value === value.type)!

  /** A named text field; `unit` is said after it, and rupees before it. */
  const field = (name: TextField, label: string, props: { hint?: ReactNode; optional?: boolean; rupees?: boolean; unit?: string; type?: 'text' | 'date' | 'time'; maxLength?: number; capitals?: boolean } = {}) => (
    <Field id={`${formId}-${name}`} label={label} hint={props.hint} optional={props.optional} error={errors[name]}>
      {(control) => {
        const input = (
          <TextInput
            {...control}
            name={name}
            type={props.type ?? 'text'}
            prefix={props.rupees ? '₹' : undefined}
            inputMode={props.rupees || props.unit ? 'numeric' : undefined}
            autoCapitalize={props.capitals ? 'characters' : undefined}
            spellCheck={false}
            autoComplete="off"
            maxLength={props.maxLength}
            value={value[name]}
            onChange={(event) => set(name, props.capitals ? event.target.value.toUpperCase() : event.target.value)}
          />
        )
        return props.unit ? (
          <span className={own.unit}>
            {input}
            <span aria-hidden="true">{props.unit}</span>
          </span>
        ) : (
          input
        )
      }}
    </Field>
  )

  return (
    <>
      <OfficeForm id={`${formId}-form`} onSubmit={form.onSubmit} noValidate className={styles.form}>
        {id ? <input type="hidden" name="id" value={id} /> : null}
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        {/* A new discount's fields are held while it is added: what was typed then would be left behind as its own screen opens. */}
        <fieldset disabled={Boolean(readOnly) || (adding && form.pending)} className={styles.fields}>
          <legend className="visually-hidden">Discount</legend>

          {adding ? (
            <fieldset className={own.choices}>
              <legend>How customers get it</legend>
              <Radio name="kind" value="code" checked={isCode} onChange={() => set('kind', 'code')} label="Discount code" hint="Customers enter it in the bag or at checkout." />
              <Radio name="kind" value="offer" checked={!isCode} onChange={() => set('kind', 'offer')} label="Automatic offer" hint="Applies when the items in the bag qualify, and is shown on product pages." />
            </fieldset>
          ) : (
            <p className={styles.note}>{isCode ? 'Discount code. Customers enter it in the bag or at checkout.' : 'Automatic offer. It applies when the items in the bag qualify, and is shown on product pages.'}</p>
          )}

          {isCode ? (
            <div className={styles.pair}>{field('code', 'Code', { hint: '3 to 20 letters and numbers, for example WELCOME10. Customers can enter it in capitals or small letters.', maxLength: 20, capitals: true })}</div>
          ) : null}

          <div className={styles.group}>
            <h2 className={styles.groupTitle}>Discount</h2>
            <div className={styles.pair}>
              <Field id={`${formId}-type`} label="Type" hint={<Typeset text={type.example} />}>
                {(control) => (
                  <Select {...control} name="type" value={value.type} onChange={(event) => set('type', event.target.value as DiscountFormValue['type'])}>
                    {DISCOUNT_TYPES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <div className={styles.pair}>
              {value.type === 'bundle' || value.type === 'multibuy'
                ? field('quantity', value.type === 'bundle' ? 'Number of items' : 'Number of items or more', { unit: 'items', hint: `From 2 to ${MAX_ITEMS}.`, maxLength: 2 })
                : null}
              {value.type === 'bundle' ? field('price', 'Price for those items together', { rupees: true, hint: 'Includes GST. The highest-priced items are grouped first.' }) : null}
              {value.type === 'percent' || value.type === 'multibuy' ? field('percent', 'Percentage off', { unit: '%', hint: `From 1 to ${MAX_PERCENT}.`, maxLength: 2 }) : null}
              {value.type === 'percent' ? field('cap', 'Maximum discount', { rupees: true, optional: true, hint: 'The most this discount can take off an order.' }) : null}
              {value.type === 'amount' ? field('amount', 'Amount off', { rupees: true, hint: 'Taken off the items covered. Includes GST.' }) : null}
            </div>
          </div>

          <div className={styles.group}>
            <h2 className={styles.groupTitle}>Items covered</h2>
            <fieldset className={own.choices} aria-describedby={errors.categoryIds ? `${formId}-categories-error` : undefined}>
              <legend>Categories</legend>
              <Radio name="everyCategory" value="every" checked={value.everyCategory} onChange={() => set('everyCategory', true)} label="All categories" hint="Including any you add later." />
              <Radio name="everyCategory" value="chosen" checked={!value.everyCategory} onChange={() => set('everyCategory', false)} label="Specific categories" />
              {value.everyCategory ? null : (
                <div className={own.categories}>
                  {options.categories.map((category) => (
                    <Checkbox
                      key={category.id}
                      name="categoryIds"
                      value={category.id}
                      checked={value.categoryIds.includes(category.id)}
                      onChange={(event) =>
                        set('categoryIds', event.target.checked ? [...value.categoryIds, category.id] : value.categoryIds.filter((other) => other !== category.id))
                      }
                      label={<Typeset text={category.name} />}
                      hint={category.hidden ? 'Hidden from the shop.' : undefined}
                    />
                  ))}
                </div>
              )}
              {errors.categoryIds ? (
                <p id={`${formId}-categories-error`} role="alert" className={styles.alert}>
                  <Icon name="alert" size={16} />
                  {errors.categoryIds}
                </p>
              ) : null}
            </fieldset>
            <Checkbox name="includesSale" checked={value.includesSale} onChange={(event) => set('includesSale', event.target.checked)} label="Include Sale items" hint="Sale items are otherwise excluded." />
            {namesItems(value) ? (
              <div className={styles.pair}>{field('goods', 'What the items are called', { hint: 'As in “Any 2 shirts”: a plural in lower case, for example shirts or linen shirts.', maxLength: 30 })}</div>
            ) : null}
          </div>

          <div className={styles.group}>
            <h2 className={styles.groupTitle}>Conditions</h2>
            <div className={styles.pair}>
              {field('minimumGoods', 'Minimum order value', { rupees: true, optional: value.type !== 'amount', hint: 'The value of the items in the bag, before any discount and delivery.' })}
            </div>
            {isCode ? (
              <>
                <div className={styles.pair}>
                  {field('customerLimit', 'Uses per customer', { unit: 'orders', optional: true, hint: 'Counted by account and mobile number. Leave blank for no limit.', maxLength: 4 })}
                  {field('totalLimit', 'Total uses', { unit: 'orders', optional: true, hint: 'For all customers together. Leave blank for no limit.', maxLength: 9 })}
                </div>
                <Checkbox name="firstOrderOnly" checked={value.firstOrderOnly} onChange={(event) => set('firstOrderOnly', event.target.checked)} label="First orders only" hint="For customers who have not ordered before, checked by account and mobile number." />
              </>
            ) : null}
          </div>

          <div className={styles.group}>
            <h2 className={styles.groupTitle}>Dates</h2>
            <p className={styles.groupText}>Times are Indian Standard Time. Without a start date, the discount applies as soon as you save it. Without an end date, it applies until you pause it.</p>
            <div className={styles.pair}>
              {field('startDate', 'Start date', { type: 'date', optional: true })}
              {field('startTime', 'Start time', { type: 'time', optional: true, hint: 'Leave blank for the start of the day.' })}
            </div>
            <div className={styles.pair}>
              {field('endDate', 'End date', { type: 'date', optional: true, hint: 'The last day of the discount.' })}
              {field('endTime', 'End time', { type: 'time', optional: true, hint: 'Leave blank for the end of the day.' })}
            </div>
          </div>
        </fieldset>

        <Outcome value={value} options={options} />

        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        {adding ? (
          <div className={styles.actions}>
            <Button type="submit" loading={form.pending} loadingLabel="Adding the discount">
              Add discount
            </Button>
          </div>
        ) : null}
      </OfficeForm>
      {adding ? null : <DraftBar form={`${formId}-form`} version={doc.version} edited={doc.edited} state="Changes apply as soon as you save. Orders already placed keep their discount." drafts={false} pending={form.pending} readOnly={readOnly} />}
    </>
  )
}

/** What customers will read, how many products it covers, and one order worked out. */
function Outcome({ value, options }: { value: DiscountFormValue; options: DiscountOptions }) {
  const read = readDiscount(value)
  const titleId = useId()
  const effect = read.ok ? discountEffect(read.terms, options.products) : null
  const example = effect?.example ?? null
  return (
    <section aria-labelledby={titleId} className={own.outcome}>
      <h2 id={titleId} className={own.outcomeTitle}>
        What customers see
      </h2>
      {!read.ok || !effect ? (
        <p className={styles.note}>Complete the details above to see the wording and an example.</p>
      ) : (
        <dl>
          <div>
            <dt>Wording</dt>
            <dd>
              <Typeset text={discountLabel(read.terms)} />
            </dd>
          </div>
          <div>
            <dt>Products covered</dt>
            <dd>
              {effect.covered === 0 ? 'None of the products in the shop now.' : `${effect.covered} of the ${countLabel(options.products.length, 'product')} in the shop now.`}
              {effect.saleLeftOut ? ` ${countLabel(effect.saleLeftOut, 'Sale item')} excluded.` : null}
            </dd>
          </div>
          {effect.covered ? (
            <div>
              <dt>Example</dt>
              <dd>
                {example ? (
                  <>
                    <span className="num">{example.quantity}</span> × <Typeset text={example.product} />: <span className="price">{formatINR(example.pays)}</span> instead of{' '}
                    <span className="price">{formatINR(example.goods)}</span>, a saving of <span className="price">{formatINR(example.saves)}</span>.
                    {example.saves * 2 > example.goods ? ' The saving is more than half the price. Please check the details.' : null}
                  </>
                ) : (
                  'This discount does not reduce the price of any product in the shop. Please check the amounts.'
                )}
              </dd>
            </div>
          ) : null}
        </dl>
      )}
    </section>
  )
}
