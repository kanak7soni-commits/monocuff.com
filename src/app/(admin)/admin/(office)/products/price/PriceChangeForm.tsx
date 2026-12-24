'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useId, useState, type ReactNode } from 'react'
import { changePricesAction, type BulkResult } from '@/app/actions/admin/bulk'
import { countLabel } from '@/lib/admin-format'
import { asSeen } from '@/lib/admin-products'
import type { ProductOutcome } from '@/lib/admin-result'
import type { ClothingRates } from '@/lib/gst'
import { changedPrice, MAX_CHANGE_PERCENT, NEW_PRICE_CHANGE, priceChangeOutcome, priceChangeProblem, readPriceChange, type PriceChangeValue } from '@/lib/price-change'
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
import { newPriceOutcome } from '../price-words'
import styles from '../products.module.css'

/** The change and, for each product, its price now, the new one and what follows from it, kept in step with the form. */
export function PriceChangeForm({ products, clothing, now }: { products: readonly SaleCandidate[]; clothing: ClothingRates; now: Date }) {
  const router = useRouterHere()
  const id = useId()
  const [value, setValue] = useState<PriceChangeValue>(NEW_PRICE_CHANGE)
  const [failed, setFailed] = useState<readonly ProductOutcome[]>([])
  const form = useAdminForm<BulkResult>(changePricesAction, {
    onSuccess: (result) => {
      const refusals = (result.ok ? (result.outcomes ?? []) : []).filter((outcome) => !outcome.ok)
      if (result.message) toast({ message: result.message })
      if (!refusals.length) return router.push('/admin/products')
      // What was typed is done for the others: left in the form, it would change them again.
      setFailed(refusals)
      setValue((v) => ({ ...v, percent: '', amount: '' }))
    },
  })
  const { change } = readPriceChange(value)
  const rows = products.map((product) => {
    const price = change && product.regular ? changedPrice(product.regular, change) : null
    return { product, price, problem: price === null ? null : priceChangeProblem(product, price) }
  })
  const ready = rows.filter((row) => row.price !== null && !row.problem)
  const slugs = products.map((p) => p.slug).join(',')

  const choice = <Name extends 'direction' | 'kind' | 'ending'>(name: Name, option: PriceChangeValue[Name], label: string, hint?: ReactNode) => (
    <Radio name={name} value={option} checked={value[name] === option} onChange={() => setValue((v) => ({ ...v, [name]: option }))} label={label} hint={hint} />
  )
  const amount = (name: 'percent' | 'amount', label: string, hint: string) => (
    <Field id={`${id}-${name}`} label={label} hint={hint} error={form.errors[name]}>
      {(control) => {
        const input = (
          <TextInput
            {...control}
            name={name}
            prefix={name === 'amount' ? '₹' : undefined}
            inputMode={name === 'amount' ? 'numeric' : 'decimal'}
            className={name === 'amount' ? 'price' : undefined}
            autoComplete="off"
            maxLength={name === 'amount' ? 12 : 6}
            value={value[name]}
            onChange={(event) => setValue((v) => ({ ...v, [name]: event.target.value }))}
            disabled={form.pending}
          />
        )
        return name === 'amount' ? (
          input
        ) : (
          <span className={discounts.unit}>
            {input}
            <span aria-hidden="true">%</span>
          </span>
        )
      }}
    </Field>
  )

  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={catalogue.form}>
      {failed.length ? <NotChanged outcomes={failed} onClose={() => setFailed([])} /> : null}
      <input type="hidden" name="products" value={slugs} />
      <input type="hidden" name="seen" value={JSON.stringify(Object.fromEntries(products.map((p) => [p.slug, asSeen(p.regular, p.onSale ? p.price : null)])))} />
      <div className={catalogue.pair}>
        <fieldset disabled={form.pending} className={discounts.choices}>
          <legend>Change</legend>
          {choice('direction', 'raise', 'Raise the prices')}
          {choice('direction', 'lower', 'Lower the prices')}
        </fieldset>
        <fieldset disabled={form.pending} className={discounts.choices}>
          <legend>By</legend>
          {choice('kind', 'percent', 'A percentage', 'Of each product’s own price.')}
          {choice('kind', 'amount', 'An amount', 'The same for every product.')}
        </fieldset>
      </div>
      <div className={catalogue.pair}>
        {value.kind === 'percent' ? amount('percent', 'Percentage', `Up to ${MAX_CHANGE_PERCENT[value.direction]}, for example 10 or 7.5.`) : amount('amount', 'Amount', 'In whole rupees, including GST.')}
        <fieldset disabled={form.pending} className={discounts.choices}>
          <legend>Round to</legend>
          {choice('ending', 'rupee', 'The nearest rupee')}
          {choice('ending', 'nine', 'The nearest price ending in 9', <Typeset text="For example ₹1,319 in place of ₹1,320." />)}
        </fieldset>
      </div>

      <div className={catalogue.group}>
        <h2 className={catalogue.groupTitle}>New prices</h2>
        <p className={catalogue.groupText}>
          This changes the regular price, which the product page shows as the MRP.{' '}
          {value.direction === 'raise' ? (
            'An item may not be sold above the MRP on its label. Current and scheduled sale prices do not change, and each “was” price remains the lowest price in the 30 days before the sale.'
          ) : (
            <>
              Current and scheduled sale prices do not change. A lower price is shown without a “was” price. To show one, <Link href={`/admin/products/sale?products=${slugs}`}>set a sale</Link> instead.
            </>
          )}
        </p>
        <DataTable
          caption="New prices"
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
            { key: 'now', header: 'Price now', width: '14%', cell: ({ product }) => (product.regular ? <Price amount={product.regular} size="sm" /> : 'Not set') },
            { key: 'new', header: 'New price', width: '14%', cell: ({ price, problem }) => (price !== null && !problem ? <Price amount={price} size="sm" /> : 'None') },
            {
              key: 'follows',
              header: 'What changes',
              cell: ({ product, price, problem }) => {
                if (problem) return <Typeset text={`Not changed. ${problem}`} />
                if (price === null) return product.regular ? 'Enter the change above.' : 'Not changed. It has no price yet.'
                return <Typeset text={newPriceOutcome(product, price, priceChangeOutcome(product, price, clothing, now), now)} />
              },
            },
          ]}
        />
      </div>

      <FormAlert form={form} summary />
      <div className={catalogue.actions}>
        <Button type="submit" loading={form.pending} loadingLabel="Changing prices" disabled={change !== null && ready.length === 0}>
          {change && ready.length ? `Change the price of ${countLabel(ready.length, 'product')}` : 'Change price'}
        </Button>
      </div>
    </OfficeForm>
  )
}
