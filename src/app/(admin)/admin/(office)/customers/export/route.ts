import { customersCsv, customersFileName } from '@/lib/admin-customers'
import { recordAction } from '@/server/admin/audit'
import { exportCustomers } from '@/server/admin/customers'
import { can } from '@/server/admin/permissions'
import { getStaff } from '@/server/admin/session'
import { db } from '@/server/db/client'
import { customerFilter } from '../filter'

const noStore = { 'Cache-Control': 'no-store' }

/**
 * GET /admin/customers/export (the list's filters): the customers shown, as a CSV file. Owners and
 * managers only (customers.edit), with what each spent for those who may see it (figures.view). Each download is in History with its filters, as the file holds
 * personal data. Never cached.
 */
export async function GET(request: Request): Promise<Response> {
  const staff = await getStaff()
  if (!staff || staff.mustChangePassword) return new Response('Please sign in to the office.', { status: 401, headers: noStore })
  if (!can(staff.role, 'customers.edit')) return new Response('Only managers and owners can download the customer list.', { status: 403, headers: noStore })
  const { q, ...filter } = customerFilter(Object.fromEntries(new URL(request.url).searchParams), staff.role)
  const rows = await exportCustomers({ q, ...filter })
  // What was searched for is somebody's name or number, so History says only that there was a search.
  await recordAction(db, staff, 'customer.exported', 'customer', 'list', { count: rows.length, ...(q ? { searched: true } : {}), ...Object.fromEntries(Object.entries(filter).filter(([, value]) => value)) })
  return new Response(`\uFEFF${customersCsv(rows, { spent: can(staff.role, 'figures.view') })}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${customersFileName()}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
