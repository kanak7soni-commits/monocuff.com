'use client'

import Link from 'next/link'
import { useId, useRef, useState, useTransition, type ChangeEvent } from 'react'
import { applySheetAction, checkSheetAction, type SheetAnswer } from '@/app/actions/admin/spreadsheet'
import { countLabel } from '@/lib/admin-format'
import type { ProductOutcome } from '@/lib/admin-result'
import type { OfficePrices } from '@/lib/product-sheet'
import type { PriceChange, SheetPlan, StockChange } from '@/server/admin/spreadsheet'
import { DataTable } from '@/ui/admin/DataTable'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Notice } from '@/ui/Notice'
import { Price } from '@/ui/Price'
import { toast } from '@/ui/Toast'
import catalogue from '../../_catalogue/catalogue.module.css'
import { NotChanged } from '../NotChanged'
import styles from '../products.module.css'

const FAILED = 'The file could not be read. Please check your connection and try again.'

/** Spreadsheets save CSV as UTF-8, or in Windows' own alphabet: the second only ever fails the first. */
async function fileText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Chooses a file, shows every change it would make and the rows that cannot be used, and makes the changes once they have been seen. */
export function SpreadsheetForm() {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const [pending, start] = useTransition()
  const [text, setText] = useState('')
  const [plan, setPlan] = useState<SheetPlan | null>(null)
  const [again, setAgain] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [refused, setRefused] = useState<readonly ProductOutcome[]>([])

  function show(answer: SheetAnswer) {
    if (!answer.ok) {
      setProblem(answer.message)
      setPlan(null)
    } else if (answer.step === 'plan') {
      setPlan(answer.plan)
      setAgain(answer.message ?? null)
      requestAnimationFrame(() => results.current?.focus())
    } else {
      clear()
      setRefused(answer.refused)
      toast({ message: answer.message })
    }
  }

  function clear() {
    setText('')
    setPlan(null)
    setAgain(null)
    setProblem(null)
    setRefused([])
    if (input.current) input.current.value = ''
  }

  function run(action: () => Promise<SheetAnswer>) {
    start(async () => {
      try {
        show(await action())
      } catch {
        setProblem(FAILED)
      }
    })
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    setPlan(null)
    setAgain(null)
    setProblem(null)
    setRefused([])
    if (!file) return
    run(async () => {
      const read = await fileText(file)
      setText(read)
      return checkSheetAction(read)
    })
  }

  const changes = plan ? plan.prices.length + plan.stock.length : 0
  return (
    <div className={catalogue.stack}>
      {refused.length ? <NotChanged outcomes={refused} onClose={() => setRefused([])} /> : null}
      <Field id={`${id}-file`} label="Spreadsheet (CSV)" hint="Save the file as CSV in your spreadsheet first. Nothing changes until you confirm." error={problem ?? undefined}>
        {(control) => <input {...control} ref={input} type="file" accept=".csv,.txt,text/csv" onChange={choose} disabled={pending} className={styles.fileInput} />}
      </Field>
      <p role="status" className={catalogue.note}>
        {pending ? (plan ? 'Saving the changes.' : 'Reading the file.') : null}
      </p>
      {plan ? (
        <div ref={results} tabIndex={-1} role="region" aria-label="Changes in the file" className={styles.sheet}>
          {again ? <Notice tone="info">{again}</Notice> : null}
          {plan.problems.length ? (
            <Notice tone="error" title={`${countLabel(plan.problems.length, 'row')} cannot be used and will be left as ${plan.problems.length === 1 ? 'it is' : 'they are'}.`}>
              <ul className={styles.sheetProblems}>
                {plan.problems.map(({ row, message }) => (
                  <li key={`${row}-${message}`}>
                    <strong>Row {row}.</strong> {message}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
          {changes === 0 ? <p>{plan.problems.length ? 'The other rows match the shop, so there is nothing to change.' : 'The file matches the shop, so there is nothing to change.'}</p> : null}
          {plan.prices.length ? <PriceChanges rows={plan.prices} /> : null}
          {plan.stock.length ? <StockChanges rows={plan.stock} /> : null}
          <div className={catalogue.buttons}>
            {changes ? (
              <Button type="button" loading={pending} loadingLabel="Saving the changes" onClick={() => run(() => applySheetAction(text, plan.key))}>
                Make {countLabel(changes, 'change')}
              </Button>
            ) : null}
            <Button type="button" variant="text" disabled={pending} onClick={clear}>
              Choose another file
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Prices({ value }: { value: OfficePrices }) {
  if (!value.price) return <>Not set</>
  return value.salePrice === null ? (
    <Price amount={value.price} size="sm" />
  ) : (
    <>
      <Price amount={value.price} size="sm" />, on sale at <Price amount={value.salePrice} size="sm" />
    </>
  )
}

function PriceChanges({ rows }: { rows: readonly PriceChange[] }) {
  return (
    <section aria-labelledby="sheet-prices">
      <h3 id="sheet-prices" className={catalogue.groupTitle}>
        {countLabel(rows.length, 'price')} will change
      </h3>
      <DataTable
        caption="Prices that will change"
        rows={rows}
        rowKey={(row) => row.slug}
        columns={[
          { key: 'name', header: 'Product', phone: 'title', width: '40%', cell: (row) => <Link href={`/admin/products/${row.slug}`}>{row.name}</Link> },
          { key: 'from', header: 'Now', cell: (row) => <Prices value={row.from} /> },
          { key: 'to', header: 'Will be', cell: (row) => <Prices value={row.to} /> },
        ]}
      />
    </section>
  )
}

function StockChanges({ rows }: { rows: readonly StockChange[] }) {
  return (
    <section aria-labelledby="sheet-stock">
      <h3 id="sheet-stock" className={catalogue.groupTitle}>
        Stock of {countLabel(rows.length, 'size')} will change
      </h3>
      <DataTable
        caption="Stock that will change"
        rows={rows}
        rowKey={(row) => row.variantId}
        columns={[
          { key: 'title', header: 'Size', phone: 'title', width: '40%', cell: (row) => <Link href={`/admin/stock/${row.variantId}`}>{row.title}</Link> },
          { key: 'sku', header: 'SKU', cell: (row) => row.sku },
          { key: 'from', header: 'Now', align: 'end', cell: (row) => <span className="num">{row.from.toLocaleString('en-IN')}</span> },
          { key: 'to', header: 'Will be', align: 'end', cell: (row) => <span className="num">{row.to.toLocaleString('en-IN')}</span> },
        ]}
      />
    </section>
  )
}
