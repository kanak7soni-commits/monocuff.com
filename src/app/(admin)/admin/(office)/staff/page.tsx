import type { Metadata } from 'next'
import { SectionPlaceholder } from '../_shell/SectionPlaceholder'

export const metadata: Metadata = { title: 'Staff' }

/** /admin/staff: provisional until the staff section is built (it replaces this file). */
export default function StaffPage() {
  return (
    <SectionPlaceholder
      title="Staff"
      permission="staff.manage"
      path="/admin/staff"
      description="Who can sign in to the office, and what each role can do."
    />
  )
}
