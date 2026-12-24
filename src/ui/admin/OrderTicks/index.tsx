'use client'

import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { markManyPackedAction } from '@/app/actions/admin/orders'
import { countLabel } from '@/lib/admin-format'
import { refused } from '@/lib/admin-result'
import { hrefForOrders } from '@/lib/office-orders'
import type { OrderStatus } from '@/lib/order-status'
import type { TogetherResult } from '@/server/admin/orders-together'
import { Button } from '@/ui/Button'
import { WhenReady } from '@/ui/admin/OfficeForm'
import { pageRead } from '@/ui/admin/PageRead'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { pinnedBar } from '@/ui/PinnedBar'
import { Checkbox } from '@/ui/Checkbox'
import { Notice } from '@/ui/Notice'
import { sentFrom } from '@/ui/still-there'
import { toast } from '@/ui/Toast'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useSending } from '@/ui/useSending'
import styles from './OrderTicks.module.css'

const Ticked = createContext<{ ticked: ReadonlySet<string>; toggle: (number: string) => void }>({ ticked: new Set(), toggle: () => {} })

export interface OrderTicksProps {
  /** The orders on this page of the list. `ready`: not on hold, and its parcel not coming back. `seenParcel`: what is in its parcel and on its label (parcelSeen, src/lib/order-changes.ts). */
  orders: readonly { number: string; status: OrderStatus; ready: boolean; seenParcel: string }[]
  /** Staff who pack and dispatch. */
  canFulfil: boolean
  /** Managers and owners download orders. */
  canDownload: boolean
  /** The list, with an OrderTick for each order. */
  children: ReactNode
}

/**
 * Several orders at once: a tick for each order on the page, and for those ticked a bar with what can
 * be done with them together, which stays in view while the list scrolls. Marking as packed answers
 * here; dispatching, printing and downloading open their own page with the orders ticked.
 */
export function OrderTicks({ orders, canFulfil, canDownload, children }: OrderTicksProps) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [notDone, setNotDone] = useState<string[]>([])
  const notDoneRef = useRef<HTMLDivElement>(null)
  const focus = useFocusOnceDrawn()
  const [pending, startSending] = useSending()
  const late = useLateRefusal()
  const send = useSendOnce(
    (_previous: TogetherResult | null, form: FormData) => markManyPackedAction(form),
    () => String(pageRead()),
  )
  // Only what the page shows now: an order that has left the list since is no longer ticked.
  const ticked = orders.filter((o) => chosen.has(o.number))
  const numbers = ticked.map((o) => o.number)
  const packable = ticked.filter((o) => o.ready && o.status === 'confirmed')
  const toPack = packable.map((o) => o.number)
  const toDispatch = ticked.filter((o) => o.ready && o.status === 'packed').map((o) => o.number)
  const toPrint = ticked.filter((o) => o.status !== 'pending_payment' && o.status !== 'cancelled').map((o) => o.number)
  // A cancelled order has no parcel, but keeps the invoice it had.
  const toInvoice = ticked.filter((o) => o.status !== 'pending_payment').map((o) => o.number)
  const all = orders.length > 0 && ticked.length === orders.length

  function toggle(number: string) {
    const next = new Set(chosen)
    if (!next.delete(number)) next.add(number)
    setChosen(next)
  }

  /** Above the list, which can be far from the bar that was pressed. Whoever has gone on ticking keeps their place, and is told in a message too. */
  function show(why: string[], there: boolean) {
    setNotDone(why)
    if (there) focus(() => notDoneRef.current)
    else toast({ message: why.join(' '), tone: 'info' })
  }

  function pack() {
    setNotDone([])
    const from = late.madeOn()
    const there = sentFrom()
    startSending(async () => {
      const form = new FormData()
      form.set('orders', toPack.join(','))
      form.set('seen', JSON.stringify(Object.fromEntries(packable.map((o) => [o.number, o.seenParcel]))))
      const result = await send(null, form)
      // The ticks there were when the button was pressed go with the message, not with the list once it is read again: an order ticked meanwhile keeps its tick.
      if (result.ok) {
        setChosen((now) => new Set([...now].filter((number) => !numbers.includes(number))))
        const why = result.notDone.map((n) => n.why)
        if (why.length && !late.tell(refused(why.join(' ')), from)) show(why, there())
        if (result.message) toast({ message: result.message })
      } else if (!late.tell(result, from)) {
        show([result.message], there())
      }
    })
  }

  return (
    <Ticked value={{ ticked: new Set(numbers), toggle }}>
      {notDone.length ? (
        <div ref={notDoneRef} tabIndex={-1} className={styles.notDone}>
          <Notice tone="error" title={notDone.length === 1 ? undefined : 'These orders were not marked as packed.'}>
            {notDone.join(' ')}
          </Notice>
        </div>
      ) : null}
      {orders.length ? (
        <div className={styles.top}>
          <WhenReady>
            <Checkbox label="Tick all orders on this page" checked={all} onChange={() => setChosen(new Set(all ? [] : orders.map((o) => o.number)))} />
          </WhenReady>
        </div>
      ) : null}
      {children}
      <div ref={pinnedBar} className={styles.dock} data-open={ticked.length > 0 || undefined}>
        <p className={styles.count} aria-live="polite">
          {ticked.length ? `${countLabel(ticked.length, 'order')} ticked` : ''}
        </p>
        {ticked.length ? (
          <div className={styles.steps} role="group" aria-label="For the orders ticked">
            {canFulfil && toPack.length ? (
              <Button variant="secondary" onClick={pack} loading={pending} loadingLabel="Marking as packed">
                {toPack.length === ticked.length ? 'Mark as packed' : `Mark ${toPack.length} as packed`}
              </Button>
            ) : null}
            {canFulfil && toDispatch.length ? (
              <Button variant="secondary" href={hrefForOrders('/admin/orders/dispatch', toDispatch)}>
                {toDispatch.length === ticked.length ? 'Mark as dispatched' : `Mark ${toDispatch.length} as dispatched`}
              </Button>
            ) : null}
            {toPrint.length ? (
              <>
                <Button variant="secondary" href={hrefForOrders('/admin/orders/packing-slips', toPrint)}>
                  Packing slips
                </Button>
                <Button variant="secondary" href={hrefForOrders('/admin/orders/labels', toPrint)}>
                  Address labels
                </Button>
              </>
            ) : null}
            {toInvoice.length ? (
              <Button variant="secondary" href={hrefForOrders('/admin/orders/invoices', toInvoice)}>
                GST invoices
              </Button>
            ) : null}
            {canDownload ? (
              <a href={hrefForOrders('/admin/orders/export', numbers)} className={styles.download}>
                Download
              </a>
            ) : null}
            <Button variant="text" onClick={() => setChosen(new Set())}>
              Clear ticks
            </Button>
          </div>
        ) : null}
      </div>
    </Ticked>
  )
}

/** The tick beside an order's number in the list. */
export function OrderTick({ number }: { number: string }) {
  const { ticked, toggle } = useContext(Ticked)
  return (
    <WhenReady>
      <Checkbox className={styles.tick} label={<span className="visually-hidden">Tick order {number}</span>} checked={ticked.has(number)} onChange={() => toggle(number)} />
    </WhenReady>
  )
}
