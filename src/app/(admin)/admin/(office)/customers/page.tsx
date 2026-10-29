import type { Metadata } from 'next'
import { SectionPlaceholder } from '../_shell/SectionPlaceholder'

export const metadata: Metadata = { title: 'Customers' }

/** /admin/customers: provisional until the customers section is built (it replaces this file). */
export default function CustomersPage() {
  return (
    <SectionPlaceholder
      title="Customers"
      permission="customers.view"
      path="/admin/customers"
      description="Contact details, consents, addresses, orders and returns."
    />
  )
}
