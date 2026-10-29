import type { Metadata } from 'next'
import { SectionPlaceholder } from '../_shell/SectionPlaceholder'

export const metadata: Metadata = { title: 'Returns' }

/** /admin/returns: provisional until the returns section is built (it replaces this file). */
export default function ReturnsPage() {
  return (
    <SectionPlaceholder
      title="Returns"
      permission="returns.view"
      path="/admin/returns"
      description="Returns to collect, receive, refund or exchange."
    />
  )
}
