import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { addCustomerNoteAction, eraseCustomerAction, setCustomerCodAction, withdrawConsentAction } from '@/app/actions/admin/customers'
import { countLabel, formatDay } from '@/lib/admin-format'
import { inSentence, returnOutcome } from '@/lib/admin-orders'
import { signInWays } from '@/lib/admin-customers'
import { asSeen } from '@/lib/admin-products'
import { hrefWith } from '@/lib/admin-query'
import { formatFullDate } from '@/lib/dates'
import { orderSourceLabel } from '@/lib/office-orders'
import { listed } from '@/lib/pay-methods'
import { offersWhatsapp } from '@/lib/site/settings'
import { customerTold, isReached } from '@/lib/updates'
import { formatMobile } from '@/server/auth'
import { customerCalled, getCustomer, heldApart, newsletterSource, type CustomerAddress, type CustomerDetail, type CustomerOrderRow, type CustomerReturnRow } from '@/server/admin/customers'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { accountReach, toldOfNewDetails } from '@/server/customer-reach'
import { sendsOnWhatsapp } from '@/server/senders/updates'
import { getSettings } from '@/server/site'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { WriteToCustomer } from '@/ui/admin/CustomerMessage'
import { DataTable } from '@/ui/admin/DataTable'
import { DownloadLink } from '@/ui/admin/DownloadLink'
import { KeyValue } from '@/ui/admin/KeyValue'
import { NoteForm } from '@/ui/admin/NoteForm'
import { NoteList } from '@/ui/admin/NoteList'
import { OrderPaymentChip } from '@/ui/admin/OrderChips'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip, ReturnChip, StatusChip } from '@/ui/admin/StatusChip'
import { Stamp } from '@/ui/admin/Stamp'
import { Price } from '@/ui/Price'
import { Skeleton } from '@/ui/Skeleton'
import styles from '../customers.module.css'
import detail from './customer.module.css'
import { AddOrder } from './AddOrder'
import { EditCustomer } from './EditCustomer'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return titleOf('customer', (await params).id, 'Customer', (name) => `${name}, customer`)
}

type Params = Promise<{ id: string }>

const CRUMB = { label: 'Customers', href: '/admin/customers' }

/**
 * /admin/customers/<id>: one customer, by their account's id or, for a guest, their mobile number.
 * Their orders and returns (each leading to its page in the office), with orders placed as a guest
 * with a mobile number or email address they signed in with beside them; how to reach them, what they agreed to
 * receive and when, their saved addresses and Notify me requests, and internal notes. Managers and
 * owners see what they spent in all, edit the details, stop cash on delivery, withdraw a consent, and download or erase the data.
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

async function CustomerOffice({ params }: { params: Params }) {
  const { id } = await params
  const staff = await requireStaff('customers.view', `/admin/customers/${encodeURIComponent(id)}`)
  const [customer, settings] = await Promise.all([getCustomer(id), getSettings()])
  if (!customer) notFound()
  // A guest's address leads to the account once there is one with that number.
  if (customer.id !== id) redirect(`/admin/customers/${customer.id}`)
  const now = new Date()
  const name = customerCalled(customer)
  const guest = customer.kind === 'guest'
  const theirs = guest ? customer.guestOrders : customer.orders
  const lastOrder = theirs.find((o) => o.source !== 'replacement')
  const whatsapp = offersWhatsapp(settings)
  const canEdit = can(staff.role, 'customers.edit')
  const apart = canEdit ? await heldApart(customer) : { emailShared: false, typed: [] }
  // What they typed that no code has confirmed, when more is held for it than about their account and orders.
  const typed = apart.typed.length ? listed(apart.typed, 'and') : null
  const perhapsAnother = `${apart.typed.length > 1 ? 'These contact details have' : `${typed} has`} not been confirmed with a code, and may belong to another person.`
  // The last message, once their data is erased, goes to the address or number they had.
  const reach = accountReach({ ...customer, emailSignsIn: customer.emailSignsIn || guest }, settings)

  return (
    <>
      <PageHeader
        breadcrumbs={[CRUMB, { label: name }]}
        title={name}
        status={
          <>
            {guest ? <Chip tone="neutral">Guest</Chip> : null}
            {customer.codBlocked ? <Chip tone="attention">No cash on delivery</Chip> : null}
          </>
        }
        actions={
          <>
            <WriteToCustomer about="customer" reference={customer.id} email={customer.email} mobile={whatsapp ? customer.mobile : null} subject="" />
            {canEdit && !guest ? <EditCustomer id={customer.id} seen={asSeen(customer.name, customer.mobile, customer.email)} name={customer.name ?? ''} mobile={customer.mobile ? formatMobile(customer.mobile).replace(/^\+91 /, '') : ''} email={customer.email ?? ''} emailSignsIn={customer.emailSignsIn} told={toldOfNewDetails(customer, settings)} /> : null}
          </>
        }
        description={`${guest ? 'First ordered' : 'Customer since'} ${formatFullDate(customer.joinedAt)}. ${countLabel(customer.totals.orders, 'order')}${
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
        <a href="#customer-details">{guest ? 'Message preferences and notes' : 'Message preferences, addresses and notes'}</a>
      </p>

      <div className={detail.grid}>
        <div className={detail.main}>
          <AdminSection title="Orders" description={ordersLine(customer, can(staff.role, 'figures.view'))} actions={canEdit && !guest ? <AddOrder customer={customer.id} /> : null}>
            <OrdersTable rows={theirs} now={now} caption={`Orders placed by ${name}`} empty="No orders yet." search={customer.mobile ?? customer.email} />
          </AdminSection>

          {!guest && customer.guestOrders.length ? (
            <AdminSection
              title="Guest orders"
              description="Orders placed without signing in, with the mobile number or email address on this customer’s account at the time."
            >
              <OrdersTable rows={customer.guestOrders} now={now} caption="Guest orders with the customer’s mobile number or email address" empty="None." search={customer.mobile ?? customer.email} />
            </AdminSection>
          ) : null}

          <AdminSection title="Returns">
            <ReturnsTable rows={customer.returns} now={now} />
          </AdminSection>

          {customer.notify.length ? (
            <AdminSection title="Notify me requests" description="Sold-out sizes the customer asked to be notified about.">
              <DataTable<CustomerDetail['notify'][number]>
                caption="Notify me requests"
                rows={customer.notify}
                rowKey={(n) => n.id}
                columns={[
                  { key: 'item', header: 'Item', phone: 'title', cell: (n) => n.item },
                  { key: 'asked', header: 'Requested', cell: (n) => <Stamp at={n.createdAt} now={now} /> },
                  { key: 'told', header: 'Customer notified', cell: (n) => (n.notifiedAt ? <Stamp at={n.notifiedAt} now={now} /> : 'Not yet') },
                ]}
              />
            </AdminSection>
          ) : null}

          {canEdit ? (
            <AdminSection
              title="Personal data"
              description="Under the privacy policy, a customer can ask for a copy of their personal data, or for it to be erased, and must be answered within one month. Please confirm the person’s identity first."
            >
              <div className={detail.data}>
                <DownloadLink href={`/admin/customers/${customer.id}/data`} label="Download their data" note={`One file with their details, orders, reviews and messages, to send to the customer. Recorded in History.${typed ? ` Anything else held for ${typed} is left out.` : ''}`} />
                {typed ? <DownloadLink href={`/admin/customers/${customer.id}/data?confirmed=yes`} label={`Download with everything held for ${typed}`} note={`${perhapsAnother} Use this only if you know that ${apart.typed.length > 1 ? 'they are' : 'it is'} the customer’s own.`} /> : null}
                <ConfirmDialog
                  trigger={{ label: guest ? 'Erase personal data' : 'Close account and erase data', variant: 'secondary' }}
                  title={guest ? 'Erase personal data?' : 'Close account and erase data?'}
                  confirmLabel={guest ? 'Erase personal data' : 'Close account and erase data'}
                  pendingLabel="Erasing"
                  cancelLabel="Keep data"
                  hidden={{ customer: customer.id }}
                  fields={typed ? [{ name: 'confirmed', kind: 'checkbox', label: `Also erase everything else held for ${typed}`, hint: `${perhapsAnother} Tick this only if you know that ${apart.typed.length > 1 ? 'they are' : 'it is'} the customer’s own.` }] : undefined}
                  action={eraseCustomerAction}
                >
                  <p>
                    {guest
                      ? 'This removes the customer’s messages, Notify me requests, newsletter subscription and notes.'
                      : 'This removes the account, saved addresses, bag, wishlist, reviews, messages, Notify me requests, newsletter subscription and notes.'}{' '}
                    Orders, payments, invoices, returns and answered complaints are kept, as required by law. This cannot be undone.
                  </p>
                  {apart.emailShared ? <p>Another customer also uses {customer.email}. The newsletter subscription, Notify me requests and messages for this address are kept, except those from this customer’s own account, orders and returns.</p> : null}
                  <p>
                    {isReached(reach) ? 'The customer is sent a confirmation.' : customerTold(reach, [], [], 'customer')} If an order is returned later, the messages about it are removed 48 hours after the return is complete.
                  </p>
                </ConfirmDialog>
              </div>
            </AdminSection>
          ) : null}
        </div>

        <aside id="customer-details" className={detail.side} aria-label="Contact, message preferences and notes" tabIndex={-1}>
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
                  hint: customer.mobile ? <MessagesLink to={customer.mobile} label="Messages to this number" /> : undefined,
                },
                {
                  label: 'Email',
                  value: customer.email ? <a href={`mailto:${customer.email}`}>{customer.email}</a> : null,
                  hint: customer.email ? <MessagesLink to={customer.email} label="Messages to this address" /> : undefined,
                },
                ...(guest ? [] : [{ label: 'Signs in with', value: signInWays(customer) }]),
                ...(customer.formerContacts.length ? [{ label: 'Previous contact details', value: customer.formerContacts.map((contact) => <span key={contact}>{contact}</span>) }] : []),
              ]}
            />
          </AdminSection>

          <AdminSection title="Message preferences" description="What the customer has agreed to receive. Order confirmations and delivery updates are always sent.">
            <KeyValue layout="stacked" items={consentItems(customer, sendsOnWhatsapp(settings) && !guest, canEdit)} />
          </AdminSection>

          <AdminSection title="Cash on delivery">
            <p className={detail.cod}>{customer.codBlocked ? 'Not offered to this customer. Checkout shows the other payment methods.' : 'Offered to this customer, as set in Policies.'}</p>
            {canEdit ? (
              <ConfirmDialog
                trigger={{ label: customer.codBlocked ? 'Offer cash on delivery' : 'Stop cash on delivery', variant: 'secondary' }}
                title={customer.codBlocked ? 'Offer cash on delivery?' : 'Stop cash on delivery?'}
                confirmLabel={customer.codBlocked ? 'Offer cash on delivery' : 'Stop cash on delivery'}
                pendingLabel="Saving"
                hidden={{ customer: customer.id, offered: customer.codBlocked ? 'yes' : 'no' }}
                action={setCustomerCodAction}
              >
                <p>
                  {customer.codBlocked
                    ? 'The customer can pay on delivery again.'
                    : 'Orders with this mobile number or email address can be paid by the other methods only. Orders already placed do not change. The customer is not notified.'}
                </p>
              </ConfirmDialog>
            ) : null}
          </AdminSection>

          <AdminSection title="Internal notes" description="Never shown to the customer. Also listed on their orders.">
            <NoteList notes={customer.notes} now={now} empty="No notes yet." />
            {can(staff.role, 'orders.note') ? <NoteForm number={customer.id} action={addCustomerNoteAction} /> : null}
          </AdminSection>

          {guest ? null : (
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
          )}
        </aside>
      </div>
    </>
  )
}

function MessagesLink({ to, label }: { to: string; label: string }) {
  return (
    <Link href={hrefWith('/admin/messages', {}, { q: to })} prefetch={false} className={styles.messages}>
      {label}
    </Link>
  )
}

/** What they spent in all is for those who may see the shop's takings (figures.view). */
function ordersLine(customer: CustomerDetail, seesSpent: boolean) {
  if (customer.kind === 'account' && !(seesSpent && customer.totals.orders)) return 'Orders placed while signed in, or added to the account.'
  if (!seesSpent) return undefined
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

/** What the customer agreed to receive; the WhatsApp choice only while order updates are sent there (src/server/senders/updates.ts). */
function consentItems(customer: CustomerDetail, whatsappOffered: boolean, canEdit: boolean) {
  const withdraw = (which: 'newsletter' | 'whatsapp', label: string, title: string, what: string) =>
    canEdit ? (
      <ConfirmDialog trigger={{ label, variant: 'text' }} title={title} confirmLabel={label} pendingLabel="Saving" hidden={{ customer: customer.id, which }} action={withdrawConsentAction}>
        <p>{what} Do this only at the customer’s request. Only the customer can agree again.</p>
      </ConfirmDialog>
    ) : null
  const { whatsappUpdates, newsletter } = customer.consents
  return [
    ...(whatsappOffered
      ? [
          {
            label: 'Order updates on WhatsApp',
            value: <span className={detail.chipLine}>{whatsappUpdates ? <Chip tone="positive">Yes</Chip> : <Chip tone="neutral">No</Chip>}{whatsappUpdates ? withdraw('whatsapp', 'Stop WhatsApp updates', 'Stop WhatsApp updates?', 'Order updates will no longer be sent on WhatsApp.') : null}</span>,
            hint: whatsappUpdates ? `Since ${formatFullDate(whatsappUpdates.since)}` : undefined,
          },
        ]
      : []),
    {
      label: 'Newsletter',
      value: <span className={detail.chipLine}>{newsletter.subscribed ? <Chip tone="positive">Subscribed</Chip> : <Chip tone="neutral">Not subscribed</Chip>}{newsletter.subscribed ? withdraw('newsletter', 'Unsubscribe', 'Unsubscribe this customer?', 'The customer will no longer receive the newsletter.') : null}</span>,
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

/** The most orders listed here: a stall's own number can have hundreds. The others are in Orders, found by what they have in common (`search`). */
const LISTED = 200

function OrdersTable({ rows, now, caption, empty, search }: { rows: CustomerOrderRow[]; now: Date; caption: string; empty: string; search: string | null }) {
  const table = (
    <DataTable<CustomerOrderRow>
      caption={caption}
      rows={rows.slice(0, LISTED)}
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
        {
          key: 'status',
          header: 'Status',
          phone: 'title',
          cell: (o) => (
            <>
              <StatusChip kind="order" status={o.status} />
              {o.held ? <Chip tone="attention">On hold</Chip> : null}
              {o.source === 'shop' ? null : <Chip>{orderSourceLabel(o.source)}</Chip>}
            </>
          ),
        },
        { key: 'placed', header: 'Placed', cell: (o) => <Stamp at={o.placedAt} now={now} /> },
        { key: 'payment', header: 'Payment', phone: 'hide', cell: (o) => <OrderPaymentChip source={o.source} status={o.paymentStatus} /> },
        { key: 'items', header: 'Items', align: 'end', width: '5rem', phone: 'hide', cell: (o) => <span className="num">{o.items}</span> },
        { key: 'total', header: 'Total', align: 'end', width: '8rem', cell: (o) => <Price amount={o.total} size="sm" /> },
      ]}
      empty={empty}
    />
  )
  if (rows.length <= LISTED) return table
  return (
    <>
      {table}
      <p className={detail.more}>
        The latest {LISTED} of {rows.length} orders are shown.{' '}
        <Link href={hrefWith('/admin/orders', {}, { q: search?.replace(/^\+91/, '') })} prefetch={false}>
          See all in Orders
        </Link>
      </p>
    </>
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
        { key: 'status', header: 'Status', phone: 'title', cell: (r) => <ReturnChip ret={r} /> },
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
          cell: (r) => (returnOutcome(r) !== 'Refund' ? returnOutcome(r) : r.refundAmount ? <Price amount={r.refundAmount} size="sm" /> : 'None'),
        },
      ]}
      empty="No returns."
    />
  )
}
