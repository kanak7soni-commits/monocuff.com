import { customersCsv, customersFileName } from '@/lib/admin-customers'
import { recordAction } from '@/server/admin/audit'
import { exportCustomers } from '@/server/admin/customers'
import { staffDownload } from '@/server/admin/download'
import { can } from '@/server/admin/permissions'
import { db } from '@/server/db/client'
import { customerFilter } from '../filter'

/**
 * GET /admin/customers/export (the list's filters): the customers shown, as a CSV file. Owners and
 * managers only (customers.edit), with what each spent for those who may see it (figures.view). Each
 * download is in History with its filters, as the file holds personal data.
 */
export async function GET(request: Request): Promise<Response> {
  const params = Object.fromEntries(new URL(request.url).searchParams)
  return staffDownload(
    'customers.edit',
    async (staff) => {
      const { q, ...filter } = customerFilter(params, staff.role)
      const rows = await exportCustomers({ q, ...filter })
      // What was searched for is somebody's name or number, so History says only that there was a search.
      await recordAction(db, staff, 'customer.exported', 'customer', 'list', { count: rows.length, ...(q ? { searched: true } : {}), ...Object.fromEntries(Object.entries(filter).filter(([, value]) => value)) })
      return { name: customersFileName(), csv: customersCsv(rows, { spent: can(staff.role, 'figures.view') }) }
    },
    'Only managers and owners can download the customer list.',
  )
}
