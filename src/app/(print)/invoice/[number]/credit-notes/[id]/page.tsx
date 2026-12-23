import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { isOrderNumber } from '@/lib/ids'
import { pageMetadata } from '@/lib/metadata'
import { signInHref } from '@/lib/sign-in'
import { creditNotesOf } from '@/server/invoices'
import { getOrderForViewer } from '@/server/orders'
import { getSignedInUser } from '@/server/session'
import { getSettings } from '@/server/site'
import { TaxInvoice } from '../../TaxInvoice'

type Params = Promise<{ number: string; id: string }>

/* Read in one piece, as the invoice is (../../page.tsx), and guarded by src/proxy.ts in the same way. */
export const instant = false

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number, id } = await params
  const valid = isOrderNumber(number)
  return pageMetadata({
    store: (await getSettings()).store,
    title: valid ? `Credit note for order ${number}` : 'Credit note',
    description: 'The GST credit note for your refund, to print or save as a PDF.',
    path: valid ? `/invoice/${number}/credit-notes/${encodeURIComponent(id)}` : '/account',
    noIndex: true,
  })
}

/** A GST credit note issued against an order's invoice, for the customer who placed the order. */
export default async function CreditNotePage({ params }: { params: Params }) {
  const { number, id } = await params
  if (!isOrderNumber(number)) notFound()
  const order = await getOrderForViewer(number)
  if (!order) {
    if (!(await getSignedInUser())) redirect(signInHref(`/invoice/${number}/credit-notes/${encodeURIComponent(id)}`))
    notFound()
  }
  const credit = (await creditNotesOf(order.id)).find((note) => String(note.id) === id)
  if (!credit) notFound()
  return <TaxInvoice order={order} credit={credit} back={order.userId ? `/account/orders/${order.number}` : `/order/${order.number}`} />
}
