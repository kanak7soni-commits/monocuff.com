'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useId, useState } from 'react'
import { setSaleAction, type BulkResult } from '@/app/actions/admin/bulk'
import { discountDates, readPeriod } from '@/lib/admin-discounts'
import { countLabel } from '@/lib/admin-format'
import type { ProductOutcome } from '@/lib/admin-result'
import { formatINR } from '@/lib/money'
import { MAX_SALE_PERCENT, NEW_SALE, readSaleOffer, saleOutcome, salePriceOf, saleProblem, saleSeen, type SaleFormValue } from '@/lib/sale'
import type { SaleCandidate } from '@/server/admin/sales'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { DataTable } from '@/ui/admin/DataTable'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Price } from '@/ui/Price'
import { Radio } from '@/ui/RadioCard'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { Typeset } from '@/ui/Typeset'
import catalogue from '../../_catalogue/catalogue.module.css'
import discounts from '../../discounts/discounts.module.css'
import { NotChanged } from '../NotChanged'
import { priceOutcome, priceState } from '../price-words'
import styles from '../products.module.css'

type TextFieldName = Exclude<keyof SaleFormValue, 'kind'>

/** The sale and, for each product, today's price, the sale price and what customers will see, kept in step with the form. */
export function SaleForm({ products, now }: { products: readonly SaleCandidate[]; now: Date }) {
  const router = useRouterHere()
  const id = useId()
  const [value, setValue] = useState<SaleFormValue>(NEW_SALE)
  const [failed, setFailed] = useState<readonly ProductOutcome[]>([])
  const form = useAdminForm<BulkResult>(setSaleAction, {
    onSuccess: (result) => {
      const refusals = (result.ok ? (result.outcomes ?? []) : []).filter((outcome) => !outcome.ok)
      if (result.message) toast({ message: result.message })
      if (refusals.length) setFailed(refusals)
      else router.push('/admin/site/collections/men/sale')
    },
  })
  const { offer } = readSaleOffer(value)
  const { startsAt, endsAt } = readPeriod(value)
  const rows = products.map((product) => {
    const salePrice = offer && product.regular ? salePriceOf(product.regular, offer) : null
    const problem = salePrice === null ? null : saleProblem(product, salePrice, startsAt)
    return { product, salePrice, problem }
  })
  const ready = rows.filter((row) => row.salePrice !== null && !row.problem)

  const field = (name: TextFieldName, label: string, props: { hint?: string; optional?: boolean; type?: 'date' | 'time'; unit?: '%' | '₹' } = {}) => (
    <Field id={`${id}-${name}`} label={label} hint={props.hint} optional={props.optional} error={form.errors[name]}>
      {(control) => {
        const input = (
          <TextInput
            {...control}
            name={name}
            type={props.type ?? 'text'}
            prefix={props.unit === '₹' ? '₹' : undefined}
            inputMode={props.unit ? 'numeric' : undefined}
            className={props.unit === '₹' ? 'price' : undefined}
            autoComplete="off"
            maxLength={props.unit === '%' ? 2 : undefined}
            value={value[name]}
            onChange={(event) => setValue((v) => ({ ...v, [name]: event.target.value }))}
            disabled={form.pending}
          />
        )
        return props.unit === '%' ? (
          <span className={discounts.unit}>
            {input}
            <span aria-hidden="true">%</span>
          </span>
        ) : (
          input
        )
      }}
    </Field>
  )

  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={catalogue.form}>
      {failed.length ? <NotChanged outcomes={failed} onClose={() => setFailed([])} /> : null}
      <input type="hidden" name="products" value={products.map((p) => p.slug).join(',')} />
      {/* What this page shows of each, so a sale set by a colleague meanwhile is not replaced unseen. */}
      <input type="hidden" name="seen" value={JSON.stringify(Object.fromEntries(products.map((p) => [p.slug, saleSeen(p)])))} />
      <fieldset disabled={form.pending} className={discounts.choices}>
        <legend>Reduction</legend>
        <Radio name="kind" value="percent" checked={value.kind === 'percent'} onChange={() => setValue((v) => ({ ...v, kind: 'percent' }))} label="Percentage" hint="Taken off each product’s own price, to the nearest rupee." />
        <Radio name="kind" value="price" checked={value.kind === 'price'} onChange={() => setValue((v) => ({ ...v, kind: 'price' }))} label="One price" hint="The same sale price for every product listed." />
      </fieldset>
      <div className={catalogue.pair}>
        {value.kind === 'percent' ? field('percent', 'Percentage off', { unit: '%', hint: `From 1 to ${MAX_SALE_PERCENT}.` }) : field('price', 'Sale price', { unit: '₹', hint: 'In rupees, including GST.' })}
      </div>
      <div className={catalogue.group}>
        <h2 className={catalogue.groupTitle}>Dates</h2>
        <p className={catalogue.groupText}>Times are Indian Standard Time. Without a start date, the sale starts as soon as you save it. Without an end date, it continues until you end it or set another sale.</p>
        <div className={catalogue.pair}>
          {field('startDate', 'Start date', { type: 'date', optional: true })}
          {field('startTime', 'Start time', { type: 'time', optional: true, hint: 'Leave blank for the start of the day.' })}
        </div>
        <div className={catalogue.pair}>
          {field('endDate', 'End date', { type: 'date', optional: true, hint: 'The last day of the sale.' })}
          {field('endTime', 'End time', { type: 'time', optional: true, hint: 'Leave blank for the end of the day.' })}
        </div>
      </div>

      <div className={catalogue.group}>
        <h2 className={catalogue.groupTitle}>Products in this sale</h2>
        <p className={catalogue.groupText}>
          The “was” price is the lowest price of the 30 days before the sale, as the E-Commerce Rules require. {startsAt ? 'The prices below are correct if nothing changes before the sale starts.' : null}
        </p>
        <DataTable
          caption="Products in this sale"
          rows={rows}
          rowKey={({ product }) => product.slug}
          isMuted={({ problem }) => problem !== null}
          columns={[
            {
              key: 'name',
              header: 'Product',
              phone: 'title',
              width: '28%',
              cell: ({ product }) => (
                <span className={styles.productCell}>
                  <span className={styles.thumb}>{product.image ? <Image src={product.image.src} alt="" width={40} height={50} sizes="40px" className={styles.thumbImage} /> : null}</span>
                  <Link href={`/admin/products/${product.slug}`} className={styles.name}>
                    {product.name}
                  </Link>
                </span>
              ),
            },
            { key: 'today', header: 'Price today', width: '18%', cell: ({ product }) => (product.price ? <Price amount={product.price} was={product.priorPrice} size="sm" /> : 'Not set') },
            { key: 'sale', header: 'Sale price', width: '12%', cell: ({ salePrice, problem }) => (salePrice !== null && !problem ? <Price amount={salePrice} size="sm" /> : 'None') },
            {
              key: 'sees',
              header: 'What customers will see',
              cell: ({ product, salePrice, problem }) => {
                if (problem) return `Not included. ${problem}`
                if (salePrice === null) return product.regular ? 'Enter the reduction above.' : 'Not included. It has no price yet.'
                const { priorPrice, lowest } = saleOutcome(product, salePrice, startsAt, now)
                return (
                  <>
                    <Typeset text={priceOutcome({ name: product.name, price: product.regular, salePrice, priorPrice, lowest, state: priceState(product) })} />
                    {product.onSale ? (
                      <span className={styles.replaces}>
                        Replaces its current sale at <span className="price">{formatINR(product.price)}</span>.
                        {endsAt ? (
                          <>
                            {' '}
                            When this sale ends, the price returns to <span className="price">{formatINR(product.regular)}</span>.
                          </>
                        ) : null}
                      </span>
                    ) : null}
                    {product.next ? <span className={styles.replaces}>Replaces the sale set to start: {discountDates({ startsAt: product.next.startsAt, endsAt: null }, now)}.</span> : null}
                  </>
                )
              },
            },
          ]}
        />
      </div>

      <FormAlert form={form} summary />
      <div className={catalogue.actions}>
        <Button type="submit" loading={form.pending} loadingLabel="Setting sale" disabled={offer !== null && ready.length === 0}>
          {offer && ready.length ? `Set the sale on ${countLabel(ready.length, 'product')}` : 'Set the sale'}
        </Button>
      </div>
    </OfficeForm>
  )
}
