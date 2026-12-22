import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { countLabel, formatDay } from '@/lib/admin-format'
import { inSentence } from '@/lib/admin-orders'
import { hrefWith } from '@/lib/admin-query'
import { formatFullDate } from '@/lib/dates'
import { offersWhatsapp } from '@/lib/site/settings'
import { formatMobile } from '@/server/auth'
import { getCustomer, newsletterSource, type CustomerAddress, type CustomerDetail, type CustomerOrderRow, type CustomerReturnRow } from '@/server/admin/customers'
import { requireStaff } from '@/server/admin/session'
import { getSettings } from '@/server/site'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { Stamp } from '@/ui/admin/Stamp'
import { Price } from '@/ui/Price'
import { Skeleton } from '@/ui/Skeleton'
import styles from '../customers.module.css'
import detail from './customer.module.css'

export const metadata: Metadata = { title: 'Customer' }

type Params = Promise<{ id: string }>

const CRUMB = { label: 'Customers', href: '/admin/customers' }

/**
 * /admin/customers/<id>: one customer, read-only. Their orders and returns (each leading to its
 * page in the office), with orders placed as a guest under the same email address or mobile number
 * beside them; how to reach them, what they agreed to receive and when, and their saved addresses.
 */
export default function CustomerPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Customer" breadcrumbs={[CRUMB, { label: 'Customer' }]} />
          <Skeleton lines={12} />
        </>
      }
    >
      <CustomerOffice params={params} />
    </Suspense>
  )
}

function displayName(customer: CustomerDetail): string {
  return customer.name || customer.email || (customer.mobile ? formatMobile(customer.mobile) : 'Customer')
}

async function CustomerOffice({ params }: { params: Params }) {
  const { id } = await params
  await requireStaff('customers.view', `/admin/customers/${encodeURIComponent(id)}`)
  const [customer, settings] = await Promise.all([getCustomer(id), getSettings()])
  if (!customer) notFound()
  const now = new Date()
  const name = displayName(customer)
  const lastOrder = customer.orders[0]

  return (
    <>
      <PageHeader
        breadcrumbs={[CRUMB, { label: name }]}
        title={name}
        description={`Customer since ${formatFullDate(customer.joinedAt)}. ${countLabel(customer.totals.orders, 'order')}${
          lastOrder ? `, the last ${inSentence(formatDay(lastOrder.placedAt, now))}` : ''
        }.`}
      />

      {/* Phones and tablets: how to reach them, before the list of orders (the side column comes last there). */}
      <p className={detail.quick}>
        {customer.mobile ? (
          <a href={`tel:${customer.mobile}`}>
            Call <span className="num">{formatMobile(customer.mobile)}</span>
          </a>
        ) : null}
        {customer.email ? <a href={`mailto:${customer.email}`}>Email {customer.email}</a> : null}
        <a href="#customer-details">Message preferences and saved addresses</a>
      </p>

      <div className={detail.grid}>
        <div className={detail.main}>
          <AdminSection title="Orders" description={ordersLine(customer)}>
            <OrdersTable rows={customer.orders} now={now} caption={`Orders placed by ${name}`} empty="No orders yet." />
          </AdminSection>

          {customer.guestOrders.length ? (
            <AdminSection
              title="Guest orders"
              description="Orders placed without signing in, with the same email address or mobile number. Check the name and address to confirm."
            >
              <OrdersTable rows={customer.guestOrders} now={now} caption="Guest orders with the same email address or mobile number" empty="None." />
            </AdminSection>
          ) : null}

          <AdminSection title="Returns">
            <ReturnsTable rows={customer.returns} now={now} />
          </AdminSection>
        </div>

        <aside id="customer-details" className={detail.side} aria-label="Contact, message preferences and addresses" tabIndex={-1}>
          <AdminSection title="Contact">
            <KeyValue
              layout="stacked"
              items={[
                { label: 'Name', value: customer.name },
                {
                  label: 'Mobile',
                  value: customer.mobile ? (
                    <a href={`tel:${customer.mobile}`} className="num">
                      {formatMobile(customer.mobile)}
                    </a>
                  ) : null,
                  hint: customer.mobile ? <MessagesLink to={customer.mobile} label="Messages sent to this number" /> : undefined,
                },
                {
                  label: 'Email',
                  value: customer.email ? <a href={`mailto:${customer.email}`}>{customer.email}</a> : null,
                  hint: customer.email ? <MessagesLink to={customer.email} label="Messages sent to this address" /> : undefined,
                },
                { label: 'Signs in with', value: signInWays(customer) },
              ]}
            />
          </AdminSection>

          <AdminSection title="Message preferences" description="What the customer has agreed to receive. Order confirmations and delivery updates are always sent.">
            <KeyValue layout="stacked" items={consentItems(customer, offersWhatsapp(settings))} />
          </AdminSection>

          <AdminSection title="Saved addresses">
            {customer.addresses.length ? (
              <ul className={detail.addresses}>
                {customer.addresses.map((address) => (
                  <li key={address.id} className={detail.address}>
                    <Address address={address} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.muted}>No saved addresses.</p>
            )}
          </AdminSection>
        </aside>
      </div>
    </>
  )
}

function MessagesLink({ to, label }: { to: string; label: string }) {
  return (
    <Link href={hrefWith('/admin/messages', {}, { q: to })} prefetch={false}>
      {label}
    </Link>
  )
}

function signInWays(customer: CustomerDetail): string {
  if (customer.mobile && customer.hasPassword) return 'Mobile code, or email address and password'
  if (customer.hasPassword) return 'Email address and password'
  return customer.mobile ? 'Mobile code' : 'Not set up'
}

function ordersLine(customer: CustomerDetail) {
  if (!customer.totals.orders) return 'Orders placed while signed in.'
  return (
    <>
      Total spent <span className="price">{formatPaise(customer.totals.spent)}</span>, excluding cancelled orders
      {customer.totals.refunded ? (
        <>
          ; <span className="price">{formatPaise(customer.totals.refunded)}</span> refunded
        </>
      ) : null}
      .
    </>
  )
}

function formatPaise(amount: number) {
  return <Price amount={amount} size="sm" className={detail.inlinePrice} />
}

/** What the customer agreed to receive; the WhatsApp choice only while the shop offers WhatsApp (Settings, Contact and legal). */
function consentItems(customer: CustomerDetail, whatsappOffered: boolean) {
  const { whatsappUpdates, newsletter } = customer.consents
  return [
    ...(whatsappOffered
      ? [
          {
            label: 'Order updates on WhatsApp',
            value: <span className={detail.chipLine}>{whatsappUpdates ? <Chip tone="positive">Yes</Chip> : <Chip tone="neutral">No, by SMS</Chip>}</span>,
            hint: whatsappUpdates ? `Since ${formatFullDate(whatsappUpdates.since)}` : undefined,
          },
        ]
      : []),
    {
      label: 'Newsletter',
      value: <span className={detail.chipLine}>{newsletter.subscribed ? <Chip tone="positive">Subscribed</Chip> : <Chip tone="neutral">Not subscribed</Chip>}</span>,
      hint: newsletter.subscribed
        ? `Since ${formatFullDate(newsletter.since)}, ${newsletterSource(newsletter.source)}`
        : newsletter.unsubscribedAt
          ? `Unsubscribed ${formatFullDate(newsletter.unsubscribedAt)}`
          : undefined,
    },
  ]
}

function Address({ address }: { address: CustomerAddress }) {
  return (
    <>
      <span className={detail.addressName}>
        {address.fullName}
        {address.isDefault ? <Chip tone="neutral">Default</Chip> : null}
      </span>
      <span>{address.line1}</span>
      <span>{address.line2}</span>
      {address.landmark ? <span>Landmark: {address.landmark}</span> : null}
      <span>
        {address.city}, {address.stateName} <span className="num">{address.pin}</span>
      </span>
      <span>
        Mobile <span className="num">{formatMobile(address.mobile)}</span>
      </span>
    </>
  )
}

function OrdersTable({ rows, now, caption, empty }: { rows: CustomerOrderRow[]; now: Date; caption: string; empty: string }) {
  return (
    <DataTable<CustomerOrderRow>
      caption={caption}
      rows={rows}
      rowKey={(o) => o.id}
      isMuted={(o) => o.status === 'cancelled'}
      columns={[
        {
          key: 'number',
          header: 'Order',
          phone: 'title',
          width: '8rem',
          cell: (o) => (
            <Link href={`/admin/orders/${o.number}`} className={styles.name}>
              <span className="num">{o.number}</span>
            </Link>
          ),
        },
        { key: 'status', header: 'Status', phone: 'title', cell: (o) => <StatusChip kind="order" status={o.status} /> },
        { key: 'placed', header: 'Placed', cell: (o) => <Stamp at={o.placedAt} now={now} /> },
        { key: 'payment', header: 'Payment', phone: 'hide', cell: (o) => <StatusChip kind="payment" status={o.paymentStatus} /> },
        { key: 'items', header: 'Items', align: 'end', width: '5rem', phone: 'hide', cell: (o) => <span className="num">{o.items}</span> },
        { key: 'total', header: 'Total', align: 'end', width: '8rem', cell: (o) => <Price amount={o.total} size="sm" /> },
      ]}
      empty={empty}
    />
  )
}

function ReturnsTable({ rows, now }: { rows: CustomerReturnRow[]; now: Date }) {
  return (
    <DataTable<CustomerReturnRow>
      caption="Returns"
      rows={rows}
      rowKey={(r) => r.number}
      isMuted={(r) => r.status === 'cancelled'}
      columns={[
        {
          key: 'number',
          header: 'Return',
          phone: 'title',
          width: '8rem',
          cell: (r) => (
            <Link href={`/admin/returns/${r.number}`} className={styles.name}>
              <span className="num">{r.number}</span>
            </Link>
          ),
        },
        { key: 'status', header: 'Status', phone: 'title', cell: (r) => <StatusChip kind="return" status={r.status} /> },
        {
          key: 'order',
          header: 'Order',
          cell: (r) => (
            <Link href={`/admin/orders/${r.orderNumber}`}>
              <span className="num">{r.orderNumber}</span>
            </Link>
          ),
        },
        { key: 'requested', header: 'Requested', cell: (r) => <Stamp at={r.createdAt} now={now} /> },
        { key: 'items', header: 'Items', align: 'end', width: '5rem', phone: 'hide', cell: (r) => <span className="num">{r.items}</span> },
        {
          key: 'value',
          header: 'Outcome',
          align: 'end',
          cell: (r) => (r.resolution === 'exchange' ? 'Exchange' : <Price amount={r.refundAmount} size="sm" />),
        },
      ]}
      empty="No returns."
    />
  )
}
