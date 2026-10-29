import type { Metadata } from 'next'
import { SectionPlaceholder } from '../_shell/SectionPlaceholder'

export const metadata: Metadata = { title: 'Orders' }

/** /admin/orders: provisional until the orders section is built (it replaces this file). */
export default function OrdersPage() {
  return (
    <SectionPlaceholder
      title="Orders"
      permission="orders.view"
      path="/admin/orders"
      description="Every order, with its status, payment and delivery."
    />
  )
}
