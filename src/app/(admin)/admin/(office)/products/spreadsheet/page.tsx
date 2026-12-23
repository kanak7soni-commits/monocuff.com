import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireStaff } from '@/server/admin/session'
import { AdminSection } from '@/ui/admin/AdminSection'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import catalogue from '../../_catalogue/catalogue.module.css'
import { DownloadProducts } from '../DownloadProducts'
import { SpreadsheetForm } from './SpreadsheetForm'

export const metadata: Metadata = { title: 'Prices and stock from a spreadsheet' }

const PATH = '/admin/products/spreadsheet'

/**
 * /admin/products/spreadsheet (owners and managers): the products as a file to change in a
 * spreadsheet, and the file read back: every price and stock change shown first, then made.
 */
export default function SpreadsheetPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: 'Upload prices and stock' }]}
        title="Upload prices and stock"
        description="Change prices and stock in a spreadsheet, then upload it. You see every change before it is made."
      />
      <Suspense fallback={<Skeleton lines={8} />}>
        <Upload />
      </Suspense>
    </>
  )
}

async function Upload() {
  await requireStaff('products.price', PATH)
  return (
    <>
      <AdminSection title="1. Download your products">
        <div className={catalogue.stack}>
          <p className={catalogue.note}>
            One row for each size. In the file, change the Price, Sale price and Stock columns. Enter the same price for every size of a product, and clear Sale price to end a sale. Changes to any other column are not used.
          </p>
          <p className={catalogue.note}>
            Stock is the quantity still for sale: items sold and not yet packed are already taken off it. If you have counted a shelf, enter the quantity counted less the number in “Sold and not yet packed”.
          </p>
          <p className={catalogue.note}>
            Please start each time from a new download and leave its “when downloaded” columns as they are. If a price or stock figure has also changed in the shop since the download, your change is not made and is listed for you to check.
          </p>
          <DownloadProducts label="Download all products" />
        </div>
      </AdminSection>
      <AdminSection title="2. Upload the file">
        <FreshVisit>
          <SpreadsheetForm />
        </FreshVisit>
      </AdminSection>
    </>
  )
}
