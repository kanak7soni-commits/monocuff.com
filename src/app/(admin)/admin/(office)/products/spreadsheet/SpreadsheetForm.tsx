'use client'

import Link from 'next/link'
import { startTransition, useId, useRef, useState, type ChangeEvent } from 'react'
import { applySheetAction, checkSheetAction, type SheetAnswer } from '@/app/actions/admin/spreadsheet'
import { countLabel } from '@/lib/admin-format'
import { refused as refusal, type ProductOutcome } from '@/lib/admin-result'
import { FORM_KEY } from '@/lib/form-key'
import { sheetText, type OfficePrices } from '@/lib/product-sheet'
import type { PriceChange, SheetPlan, StockChange } from '@/server/admin/spreadsheet'
import { Count } from '@/ui/Count'
import { DataTable } from '@/ui/admin/DataTable'
import { noAnswer } from '@/ui/admin/no-answer'
import { WhenReady } from '@/ui/admin/OfficeForm'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { Price } from '@/ui/Price'
import { toast } from '@/ui/Toast'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useSending } from '@/ui/useSending'
import catalogue from '../../_catalogue/catalogue.module.css'
import { NotChanged } from '../NotChanged'
import styles from '../products.module.css'

const FAILED = 'The file could not be read. Please check your connection and try again.'

/** Chooses a file, shows every change it would make and the rows to check, and makes the changes once they have been seen. */
export function SpreadsheetForm() {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const focus = useFocusOnceDrawn()
  const [pending, startSending] = useSending()
  const late = useLateRefusal()
  const [saving, setSaving] = useState(false)
  /** The file as it was read: its name and what is in it. */
  const [file, setFile] = useState({ name: '', text: '' })
  const [plan, setPlan] = useState<SheetPlan | null>(null)
  const [again, setAgain] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  /** Why the changes were not saved: they stay on the page, to be made again. */
  const [unsaved, setUnsaved] = useState<string | null>(null)
  const [refused, setRefused] = useState<readonly ProductOutcome[]>([])
  const save = useSendOnce((_previous: SheetAnswer | null, sent: FormData) => applySheetAction(file.text, plan?.key, sent.get(FORM_KEY)))

  function show(answer: SheetAnswer) {
    if (!answer.ok) {
      setProblem(answer.message)
      setPlan(null)
      focus(() => input.current)
    } else if (answer.step === 'plan') {
      setPlan(answer.plan)
      setAgain(answer.message ?? null)
      focus(() => results.current)
    } else {
      clear()
      setRefused(answer.refused)
      // Those not changed take the focus themselves.
      if (!answer.refused.length) focus(() => input.current)
      toast({ message: answer.message })
    }
  }

  function clear() {
    setFile({ name: '', text: '' })
    setPlan(null)
    setAgain(null)
    setProblem(null)
    setRefused([])
  }

  function run(action: () => Promise<SheetAnswer>, saves = false) {
    setSaving(saves)
    // What an earlier try was told does not stand beside this one's answer.
    setProblem(null)
    setAgain(null)
    setUnsaved(null)
    const from = late.madeOn()
    startSending(async () => {
      const answer = await action().catch((error: unknown) => noAnswer(error, FAILED))
      if (saves && !answer.ok) late.tell(answer, from)
      if (answer.ok && answer.step === 'done' && answer.refused.length) late.tell(refusal(`${countLabel(answer.refused.length, 'product was', 'products were')} not changed.`), from)
      // Drawn together with the end of the waiting: until then the field takes no focus.
      startTransition(() => {
        if (saves && !answer.ok) setUnsaved(answer.message)
        else show(answer)
      })
    })
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.currentTarget.files?.[0]
    // Emptied, or the browser says nothing when the same file is chosen again, corrected and saved under its own name.
    event.currentTarget.value = ''
    setPlan(null)
    setRefused([])
    if (!chosen) return setProblem(null)
    run(async () => {
      const text = sheetText(await chosen.arrayBuffer())
      setFile({ name: chosen.name, text })
      return checkSheetAction(text)
    })
  }

  const changes = plan ? plan.prices.length + plan.stock.length : 0
  const toCheck = new Set(plan?.problems.map(({ row }) => row)).size
  return (
    <div className={catalogue.stack}>
      {refused.length ? <NotChanged outcomes={refused} onClose={() => setRefused([])} /> : null}
      <WhenReady>
        <Field id={`${id}-file`} label="Spreadsheet (CSV)" hint="Save the file as CSV in your spreadsheet first. Nothing changes until you confirm." error={problem ?? undefined}>
          {(control) => <input {...control} ref={input} type="file" accept=".csv,.txt,text/csv" onChange={choose} disabled={pending} className={styles.fileInput} />}
        </Field>
      </WhenReady>
      <p role="status" className={catalogue.note}>
        {pending ? (saving ? 'Saving the changes.' : 'Reading the file.') : null}
      </p>
      {plan ? (
        <div ref={results} tabIndex={-1} role="region" aria-labelledby={`${id}-changes`} className={styles.sheet}>
          <p id={`${id}-changes`} className={catalogue.note}>
            Changes in {file.name}
          </p>
          {again ? <Notice tone="info">{again}</Notice> : null}
          {toCheck ? (
            <Notice tone="error" title={`${countLabel(toCheck, 'row')} to check. Nothing listed here will be changed.`}>
              <ul className={styles.sheetProblems}>
                {plan.problems.map(({ row, message }) => (
                  <li key={`${row}-${message}`}>
                    <strong>Row {row}.</strong> {message}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : null}
          {changes === 0 ? <p>{toCheck ? 'There are no other changes in this file.' : 'There are no changes in this file.'}</p> : null}
          {plan.prices.length ? <PriceChanges rows={plan.prices} /> : null}
          {plan.stock.length ? <StockChanges rows={plan.stock} /> : null}
          <div className={catalogue.buttons}>
            {changes ? (
              <Button type="button" loading={pending} loadingLabel="Saving changes" onClick={() => run(() => save(null, new FormData()), true)}>
                Make {countLabel(changes, 'change')}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="text"
              disabled={pending}
              onClick={() => {
                clear()
                focus(() => input.current)
              }}
            >
              Choose another file
            </Button>
          </div>
          {unsaved ? (
            <p role="alert" className={catalogue.alert}>
              <Icon name="alert" size={16} />
              <span>{unsaved}</span>
            </p>
          ) : null}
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
  // A count of the shelf finds these too, and they are not for sale any more.
  const sold = rows.some((row) => row.toPack > 0)
  return (
    <section aria-labelledby="sheet-stock">
      <h3 id="sheet-stock" className={catalogue.groupTitle}>
        Stock of {countLabel(rows.length, 'size')} will change
      </h3>
      {sold ? <p className={catalogue.note}>Items sold and not yet packed are still on the shelf and are not part of the stock. If you entered a shelf count, please take them off it first.</p> : null}
      <DataTable
        caption="Stock that will change"
        rows={rows}
        rowKey={(row) => row.variantId}
        columns={[
          { key: 'title', header: 'Size', phone: 'title', width: '40%', cell: (row) => <Link href={`/admin/stock/${row.variantId}`}>{row.title}</Link> },
          { key: 'sku', header: 'SKU', cell: (row) => row.sku },
          { key: 'from', header: 'Now', align: 'end', cell: (row) => <Count n={row.from} /> },
          { key: 'to', header: 'Will be', align: 'end', cell: (row) => <Count n={row.to} /> },
          ...(sold ? [{ key: 'toPack', header: 'Sold and not yet packed', align: 'end' as const, cell: (row: StockChange) => <Count n={row.toPack} /> }] : []),
        ]}
      />
    </section>
  )
}
