import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { addReturnNoteAction, changeReturnItemAction, saveRefundAccountAction } from '@/app/actions/admin/returns'
import { streetLines, townAndState } from '@/lib/address'
import { customerRef, guestRef } from '@/lib/admin-customers'
import { countLabel, formatStamp } from '@/lib/admin-format'
import { auditDetail, canCancelReturn, capitalise, inReturn, inSentence, isReturnNumber, lineTitle, newSizesToSend, nextReturnStep, returnEnded } from '@/lib/admin-orders'
import { asSeen } from '@/lib/admin-products'
import { formatDate } from '@/lib/dates'
import { enoughLeft } from '@/lib/exchange-size'
import { formatINR } from '@/lib/money'
import { courierTrackingUrl } from '@/lib/courier'
import { piecesInSentence } from '@/lib/order-summary'
import { returnRefundTiming } from '@/lib/refund-account'
import { maskedAccount, refundRouteForStaff, refundWithin } from '@/lib/refunds'
import { keptFor } from '@/lib/retention'
import { courierChargePhrase, itemChoices, sentenceCase } from '@/lib/return-terms'
import { forNewSize, newSizeInWords } from '@/lib/sizes'
import { addressee, parcelAddress } from '@/lib/site/parcels'
import { offersWhatsapp } from '@/lib/site/settings'
import { customerTold } from '@/lib/updates'
import { whatsappChat } from '@/lib/whatsapp'
import { messagesAbout } from '@/server/admin/messages'
import { can } from '@/server/admin/permissions'
import { canChangeItem, sizesInStock } from '@/server/admin/return-changes'
import { getReturnDetail, type ReturnLineView } from '@/server/admin/returns'
import { requireStaff } from '@/server/admin/session'
import { formatMobile } from '@/server/auth'
import { returnReach } from '@/server/customer-reach'
import { getMessageSettings, getSettings } from '@/server/site'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { NoteForm } from '@/ui/admin/NoteForm'
import { NoteList } from '@/ui/admin/NoteList'
import { RefundAccountDialog } from '@/ui/admin/RefundAccountDialog'
import { Chip, ReturnChip, StatusChip } from '@/ui/admin/StatusChip'
import { Timeline } from '@/ui/admin/Timeline'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import styles from '../../orders/[number]/order.module.css'
import { MessagesSection } from '../../orders/[number]/parts'
import { pickupDay, PickupActions, ReturnActions } from './parts'

type Params = Promise<{ number: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isReturnNumber(number) ? `Return ${number}` : 'Return' }
}

/**
 * /admin/returns/RT-0120: one return. The next step is the primary action (Mark as picked up, Mark as
 * received, Refund, Send the new size, Send back, Mark as exchanged); cancelling (before pickup),
 * refunding and closing are for managers and owners. Below: the items with the customer's reasons
 * and what came back, the refund, the messages and the audit trail; beside them the pickup or the
 * customer's parcel, the order with the ways to reach the customer, and internal notes.
 */
export default function ReturnPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Return" breadcrumbs={[{ label: 'Returns', href: '/admin/returns' }, { label: 'Return' }]} />
          <Skeleton lines={10} />
        </>
      }
    >
      <ReturnOffice params={params} />
    </Suspense>
  )
}

function Amount({ value }: { value: number }) {
  return <span className="price">{formatINR(value)}</span>
}

/** A parcel's courier and AWB, linked to the courier's tracking page when it has one. */
function Parcel({ carrier, awb, couriers, empty }: { carrier: string | null; awb: string | null; couriers: Parameters<typeof courierTrackingUrl>[0]; empty?: string }) {
  if (!carrier && !awb) return empty
  const url = courierTrackingUrl(couriers, carrier, awb)
  return (
    <>
      {carrier}
      {carrier && awb ? ', AWB ' : awb ? 'AWB ' : ''}
      {awb ? url ? <a href={url} className="num">{awb}</a> : <span className="num">{awb}</span> : null}
    </>
  )
}

async function ReturnOffice({ params }: { params: Params }) {
  const { number } = await params
  const staff = await requireStaff('returns.view', `/admin/returns/${encodeURIComponent(number)}`)
  const [detail, settings, wording] = await Promise.all([isReturnNumber(number) ? getReturnDetail(number) : null, getSettings(), getMessageSettings()])
  // The promises staff repeat to the customer are the store's now (Settings, Policies).
  const { promises } = settings.policies
  const parcels = parcelAddress(settings.contact)
  if (!detail) notFound()
  const { ret, order } = detail
  const now = new Date()
  const exchanges = detail.lines.filter((l) => l.exchangeSize)
  const kind = exchanges.length === detail.lines.length ? 'exchange' : 'return'
  const waiting = canCancelReturn(ret.status)
  const ended = returnEnded(ret.status)
  // An old return has no address left, nor anything written about it (src/server/old-data.ts).
  const cleared = !ret.pickupAddress.fullName
  const facts = { ...ret, lines: detail.lines }
  // An item changed to a refund after the others were refunded: only its amount is still due.
  const refundedBefore = !ended && detail.refunds.some((r) => r.status === 'processed')
  const messages = await messagesAbout(ret.number, [order.email, order.mobile])
  const canProcess = can(staff.role, 'returns.process')
  // What each item can be changed to while it can be: a refund, or another size in stock.
  const changes = new Map<number, { value: string; label: string }[]>()
  if (canProcess) {
    for (const l of detail.lines.filter((line) => canChangeItem(ret, line))) {
      const offered = itemChoices(l, l.ourFault, settings.policies.exchangesOn)
      const any = can(staff.role, 'returns.cancel')
      const sizes = enoughLeft(await sizesInStock(l, l.ourFault), l.receivedQuantity ?? l.quantity).filter(({ size }) => size !== l.exchangeSize)
      const options = [
        ...(l.exchangeSize && (offered.refund || any) ? [{ value: 'refund', label: 'Refund' }] : []),
        ...(offered.exchange || any ? sizes.map(({ size }) => ({ value: size, label: `Exchange${forNewSize(size)}` })) : []),
      ]
      if (options.length) changes.set(l.id, options)
    }
  }
  const customerPath = order.userId ? `/admin/customers/${order.userId}` : !order.erased && customerRef(guestRef(order.mobile)) ? `/admin/customers/${guestRef(order.mobile)}` : null
  const feesBack = detail.refunds.some((r) => r.fees.delivery + r.fees.cod > 0)

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Returns', href: '/admin/returns' }, { label: ret.number }]}
        title={
          <>
            Return <span className="num">{ret.number}</span>
          </>
        }
        status={
          <>
            <ReturnChip ret={ret} />
            {ret.status === 'refunded' && nextReturnStep(facts) ? <Chip tone="attention">Parcel to send</Chip> : null}
            <Chip tone="neutral">{kind === 'exchange' ? 'Exchange' : exchanges.length ? 'Refund and exchange' : 'Refund'}</Chip>
          </>
        }
        description={`${detail.bookedBy ? 'Booked' : 'Requested'} ${inSentence(formatStamp(ret.createdAt, now))} by ${detail.bookedBy ? `${detail.bookedBy} for ${order.customer}, ` : `${order.customer} for `}order ${order.number}`}
        actions={<ReturnActions detail={detail} role={staff.role} settings={settings} messages={wording} now={now} />}
      />

      <div className={styles.grid}>
        <div className={styles.main}>
          <AdminSection title="Items" description={countLabel(detail.lines.reduce((t, l) => t + l.quantity, 0), 'item')}>
            {order.replaces ? (
              <Notice tone="info" className={styles.notice} title="These items were sent as a replacement.">
                They were free of charge, so nothing is refunded on this return. If a refund is due, issue it on order <Link href={`/admin/orders/${order.replaces}`}>{order.replaces}</Link>.
              </Notice>
            ) : null}
            {ret.lateReason ? (
              <Notice tone="info" className={styles.notice} title="Accepted outside the policy.">
                {ret.lateReason}
              </Notice>
            ) : null}
            {exchanges.length && ret.exchangeAt === 'after' && waiting ? (
              <Notice tone="info" className={styles.notice} title="New size sent separately.">
                When {ret.sentBy === 'customer' ? 'the parcel has been received' : 'the courier has collected the return'}, choose “Send the new size”. Stock is deducted then.
              </Notice>
            ) : null}
            {exchanges.length && waiting && ret.exchangeAt === 'pickup' ? (
              <Notice tone="info" className={styles.notice} title="Exchange at pickup.">
                The courier delivers {exchanges.map((l) => newSizeInWords(l.exchangeSize!)).join(' and ')} when collecting the return. Stock is deducted when you mark the
                return as picked up.
              </Notice>
            ) : null}
            <DataTable<ReturnLineView>
              caption={`Items in return ${ret.number}`}
              rows={detail.lines}
              rowKey={(l) => l.id}
              columns={[
                {
                  key: 'item',
                  header: 'Item',
                  phone: 'title',
                  cell: (l) => (
                    <span className={styles.item}>
                      <Image src={l.imageSrc} alt={l.imageAlt} width={48} height={60} sizes="48px" quality={60} className={styles.thumb} />
                      <span className={styles.itemText}>
                        <span className={styles.itemName}>{l.name}</span>
                        <span className={styles.muted}>
                          {l.colourName}, {l.sizeLabel.charAt(0).toLowerCase()}
                          {l.sizeLabel.slice(1)}
                        </span>
                      </span>
                    </span>
                  ),
                },
                { key: 'qty', header: 'Qty', align: 'end', width: '4rem', cell: (l) => <span className="num">{l.quantity}</span> },
                {
                  key: 'reason',
                  header: 'Reason',
                  cell: (l) => (
                    <span className={styles.itemText}>
                      <span>{l.reason}</span>
                      {l.ourFault ? <span className={styles.muted}>Our fault</span> : null}
                      {l.comment ? <span className={styles.muted}>“{l.comment}”</span> : null}
                    </span>
                  ),
                },
                {
                  key: 'for',
                  header: 'Outcome',
                  cell: (l) =>
                    l.exchangeSize ? (
                      <span className={styles.itemText}>
                        <span>Exchange{forNewSize(l.exchangeSize)}</span>
                        {l.exchangeStock !== null && inReturn(l) && (waiting || newSizesToSend(facts)) ? (
                          <span className={styles.muted}>{l.exchangeStock > 0 ? `${l.exchangeStock} in stock` : 'Out of stock'}</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className={styles.itemText}>
                        <span>Refund</span>
                        <Amount value={l.paid} />
                      </span>
                    ),
                },
                {
                  key: 'received',
                  header: 'Received',
                  cell: (l) =>
                    l.received?.quantity === 0 ? (
                      <span className={styles.itemText}>
                        <span>Not in the parcel</span>
                        {l.received.note ? <span className={styles.muted}>{l.received.note}</span> : null}
                      </span>
                    ) : l.received ? (
                      <span className={styles.itemText}>
                        <span>
                          {l.accepted === false ? 'Not accepted' : 'Accepted'}
                          {l.received.quantity < l.quantity ? (
                            <>
                              , <span className="num">{l.received.quantity}</span> of <span className="num">{l.quantity}</span> received
                            </>
                          ) : null}
                        </span>
                        {l.accepted === false ? (
                          l.received.refusal ? <span className={styles.muted}>{l.received.refusal}</span> : null
                        ) : (
                          <span className={styles.muted}>{l.received.restocked ? (l.received.restocked < l.received.quantity ? `${l.received.restocked} returned to stock` : 'Returned to stock') : 'Not returned to stock'}</span>
                        )}
                        {l.received.note ? <span className={styles.muted}>{l.received.note}</span> : null}
                      </span>
                    ) : (
                      ended ? 'Not recorded' : 'Not yet'
                    ),
                },
                ...(changes.size
                  ? [
                      {
                        key: 'change',
                        header: 'Change',
                        cell: (l: ReturnLineView) =>
                          changes.has(l.id) ? (
                            <ConfirmDialog
                              trigger={{ label: 'Change', variant: 'text', hiddenText: ` the outcome of ${piecesInSentence([l.name])}` }}
                              title="Change outcome"
                              confirmLabel="Change outcome"
                              pendingLabel="Saving"
                              hidden={{ number: ret.number, lineId: String(l.id), seen: asSeen(l.exchangeSize) }}
                              action={changeReturnItemAction}
                              fields={[{ name: 'outcome', label: 'Outcome', kind: 'select', options: changes.get(l.id)! }]}
                            >
                              <p>
                                {lineTitle(l)}. {customerTold(returnReach(order, settings))}
                                {ret.status === 'refunded' ? ' The refund already paid does not change. If you change this item to a refund, only the amount for this item is due.' : ''}
                              </p>
                            </ConfirmDialog>
                          ) : null,
                      },
                    ]
                  : []),
              ]}
            />
          </AdminSection>

          {ret.refundAmount > 0 || detail.refunds.length || detail.limited ? (
            <AdminSection title="Refund">
              <KeyValue
                items={[
                  {
                    label: refundedBefore ? 'Still to be refunded' : 'Refund amount',
                    value: ret.refundAmount ? <Amount value={ret.refundAmount} /> : 'None',
                    hint: detail.limited ? 'Limited to the amount available to refund on the order' : ret.refundAmount && ret.fee && !refundedBefore ? `After the return fee of ${formatINR(ret.fee)}` : undefined,
                  },
                  // Once a refund is recorded, the table below says where it went.
                  ...(ret.refundAmount && !ended && !detail.refunds.some((r) => r.status === 'pending') ? [{ label: 'Refund to', value: ret.refundAccount ? maskedAccount(ret.refundAccount) : capitalise(order.refundsTo) }] : []),
                  // A refund paid in cash is not on its way anywhere.
                  ...(ret.status === 'refunded' && !ret.refundExpectedBy
                    ? []
                    : [
                        {
                          label: 'Expected by',
                          value: ret.refundExpectedBy && ended ? pickupDay(ret.refundExpectedBy) : null,
                          hint: ret.status === 'refunded' ? undefined : `${capitalise(refundWithin(returnRefundTiming(ret.refundAccount, order.paidBy), promises))} from the day of the refund`,
                        },
                      ]),
                ]}
                empty="Not yet"
              />
              {!ended && canProcess ? (
                <div className={styles.account}>
                  <p className={styles.muted}>{ret.refundAccount ? `${maskedAccount(ret.refundAccount)} is saved for this refund.` : 'To refund to a UPI ID or bank account, save the customer’s details here before the refund is issued.'}</p>
                  <RefundAccountDialog number={ret.number} saved={Boolean(ret.refundAccount)} action={saveRefundAccountAction} />
                </div>
              ) : null}
              {detail.refunds.length ? (
                <DataTable
                  caption={`Refunds for return ${ret.number}`}
                  rows={detail.refunds}
                  rowKey={(r) => r.id}
                  columns={[
                    { key: 'amount', header: 'Amount', phone: 'title', cell: (r) => <Amount value={r.amount} /> },
                    ...(feesBack ? [{ key: 'fees', header: 'Fees included', cell: (r: (typeof detail.refunds)[number]) => <Amount value={r.fees.delivery + r.fees.cod} /> }] : []),
                    { key: 'status', header: 'Status', phone: 'title', cell: (r) => <StatusChip kind="refund" status={r.status} /> },
                    { key: 'to', header: 'To', cell: (r) => refundRouteForStaff(r.method, r.payee) },
                    { key: 'by', header: 'Recorded', cell: (r) => `${formatStamp(r.createdAt, now)} by ${r.staffName}` },
                    { key: 'ref', header: 'Reference', cell: (r) => r.providerRef ?? 'None' },
                  ]}
                />
              ) : null}
              {detail.refunds
                .filter((r) => r.customerNote)
                .map((r) => (
                  <p key={r.id} className={styles.muted}>
                    Reason for the lower amount: {r.customerNote}
                  </p>
                ))}
            </AdminSection>
          ) : null}

          <MessagesSection
            messages={messages}
            role={staff.role}
            now={now}
            about="return"
            reference={ret.number}
            email={order.erased ? null : order.email}
            mobile={offersWhatsapp(settings) && !order.erased ? order.mobile : null}
          />

          <AdminSection title="History" description="Changes to this return, newest first.">
            <Timeline
              entries={detail.history.map((entry) => ({
                id: entry.id,
                at: entry.createdAt,
                title: entry.label,
                by: entry.staff.name,
                detail: auditDetail(entry.action, entry.detail),
              }))}
              empty="No changes yet."
              now={now}
            />
          </AdminSection>
        </div>

        <aside className={styles.side} aria-label="Pickup, order and notes">
          <AdminSection title={ret.sentBy === 'customer' ? 'Parcel from the customer' : 'Pickup'}>
            <KeyValue
              layout="stacked"
              items={[
                ...(ret.sentBy === 'customer'
                  ? []
                  : ret.collectedOn
                    ? [{ label: 'Collected', value: pickupDay(ret.collectedOn), hint: ret.pickupDate && ret.pickupDate !== ret.collectedOn ? `Booked for ${pickupDay(ret.pickupDate)}` : undefined }]
                    : [{ label: 'Day', value: ret.pickupDate ? pickupDay(ret.pickupDate) : null, hint: ret.pickupDate ? promises.pickupHours.replace(/^between/, 'Between') : undefined }]),
                { label: 'Courier', value: <Parcel carrier={ret.carrier} awb={ret.awb} couriers={settings.delivery.couriers} empty={ended ? 'Not recorded' : 'Not yet available'} /> },
                {
                  label: 'From',
                  value: cleared ? (
                    'No longer kept'
                  ) : (
                    <span className={styles.addressLines}>
                      <span>{ret.pickupAddress.fullName}</span>
                      {/* An order handed over at a stall has no address, unless one was given with its return. */}
                      {streetLines(ret.pickupAddress).map((line) => (
                        <span key={line}>{line}</span>
                      ))}
                      {ret.pickupAddress.landmark ? <span>Landmark: {ret.pickupAddress.landmark}</span> : null}
                      {ret.pickupAddress.line1 ? (
                        <span>
                          {townAndState(ret.pickupAddress)} <span className="num">{ret.pickupAddress.pin}</span>
                        </span>
                      ) : null}
                      <span>
                        Mobile <span className="num">{formatMobile(ret.pickupAddress.mobile)}</span>
                      </span>
                    </span>
                  ),
                  hint: cleared ? `Personal details are deleted ${keptFor('returns')} after a return is completed.` : undefined,
                },
                // The customer's own courier: what they were told is paid back, then what was.
                ...(ret.courierPaidAt
                  ? [{ label: 'Courier charge reimbursed', value: <Amount value={ret.courierPaid} />, hint: `Reference ${ret.courierPaidReference}. An expense, not part of the refund.` }]
                  : ret.sentBy === 'customer' && ret.status !== 'cancelled'
                    ? [{ label: 'Courier charge', value: <span><Typeset text={sentenceCase(courierChargePhrase(detail.courierCharge, 'the customer'))} /></span>, hint: detail.courierCharge.fault ? 'The fault is ours.' : undefined }]
                    : []),
                // Once the parcel is here, the address it came to may no longer be the one in Settings.
                ...(waiting || ret.status === 'picked_up'
                  ? [
                      {
                        label: 'To',
                        value: (
                          <span className={styles.addressLines}>
                            <span>{addressee(settings)}</span>
                            <span>{parcels.address}</span>
                            <span>
                              Telephone <span className="num">{parcels.phone}</span>
                            </span>
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
              empty="Not scheduled"
            />
            {waiting && canProcess ? <PickupActions detail={detail} settings={settings} now={now} /> : null}
          </AdminSection>
          {ret.exchangeSentOn ? (
            <AdminSection title="New size">
              <KeyValue
                layout="stacked"
                items={[
                  { label: 'Dispatched', value: pickupDay(ret.exchangeSentOn) },
                  { label: 'Courier', value: <Parcel carrier={ret.exchangeCarrier} awb={ret.exchangeAwb} couriers={settings.delivery.couriers} /> },
                ]}
              />
            </AdminSection>
          ) : null}
          {ret.sentBackAt ? (
            <AdminSection title="Sent back to the customer">
              <KeyValue
                layout="stacked"
                items={[
                  { label: 'Dispatched', value: formatDate(ret.sentBackAt) },
                  { label: 'Courier', value: <Parcel carrier={ret.sentBackCarrier} awb={ret.sentBackAwb} couriers={settings.delivery.couriers} /> },
                ]}
              />
            </AdminSection>
          ) : null}
          <AdminSection title="Order">
            <KeyValue
              layout="stacked"
              items={[
                {
                  label: 'Order',
                  value: (
                    <Link href={`/admin/orders/${order.number}`}>
                      <span className="num">{order.number}</span>
                    </Link>
                  ),
                },
                { label: 'Customer', value: customerPath ? <Link href={customerPath}>{order.customer}</Link> : order.customer, hint: order.email || undefined },
                {
                  label: 'Mobile',
                  value: (
                    <a href={`tel:${order.mobile}`} className="num">
                      {formatMobile(order.mobile)}
                    </a>
                  ),
                },
                ...(offersWhatsapp(settings) ? [{ label: 'WhatsApp', value: <a href={whatsappChat(order.mobile)}>Message on WhatsApp</a> }] : []),
                {
                  label: 'Delivered',
                  value: order.delivered ? formatDate(order.delivered) : null,
                  hint: `Delivery date given: ${pickupDay(order.promised)}`,
                },
                { label: 'Last day for returns', value: order.returnUntil ? formatDate(order.returnUntil) : null },
              ]}
            />
          </AdminSection>
          <AdminSection title="Internal notes" description="Never shown to the customer. Also listed on the order.">
            <NoteList notes={detail.notes} now={now} empty={cleared ? `Notes are deleted ${keptFor('returns')} after a return is completed. New notes can be added to the order.` : 'No notes yet.'} />
            {can(staff.role, 'orders.note') && !cleared ? <NoteForm number={ret.number} action={addReturnNoteAction} /> : null}
          </AdminSection>
        </aside>
      </div>
    </>
  )
}
