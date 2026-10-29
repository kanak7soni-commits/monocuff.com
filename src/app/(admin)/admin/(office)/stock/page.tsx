import type { Metadata } from 'next'
import { SectionPlaceholder } from '../_shell/SectionPlaceholder'

export const metadata: Metadata = { title: 'Stock' }

/** /admin/stock: provisional until the stock section is built (it replaces this file). */
export default function StockPage() {
  return (
    <SectionPlaceholder
      title="Stock"
      permission="stock.view"
      path="/admin/stock"
      description="Every size with its stock, Notify me requests and history."
    />
  )
}
