import type { Metadata } from 'next'
import { SectionPlaceholder } from '../_shell/SectionPlaceholder'

export const metadata: Metadata = { title: 'Products' }

/** /admin/products: provisional until the products section is built (it replaces this file). */
export default function ProductsPage() {
  return (
    <SectionPlaceholder
      title="Products"
      permission="products.view"
      path="/admin/products"
      description="The catalogue: words, prices, photographs, colours and sizes."
    />
  )
}
