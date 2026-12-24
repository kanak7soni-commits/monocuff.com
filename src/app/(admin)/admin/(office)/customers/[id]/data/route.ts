import { istDateValue } from '@/lib/admin-orders'
import { recordAction } from '@/server/admin/audit'
import { customerFile } from '@/server/admin/customer-file'
import { can } from '@/server/admin/permissions'
import { getStaff } from '@/server/admin/session'
import { db } from '@/server/db/client'

const noStore = { 'Cache-Control': 'no-store' }

/**
 * GET /admin/customers/<id>/data: everything held about one customer, as one page to give them
 * (the privacy policy, "Your rights"). With ?confirmed=yes, also what is held for the addresses they only typed,
 * which staff know to be theirs. Owners and managers only (customers.edit), and in History.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const staff = await getStaff()
  if (!staff || staff.mustChangePassword) return new Response('Please sign in to the office.', { status: 401, headers: noStore })
  if (!can(staff.role, 'customers.edit')) return new Response('Only managers and owners can download a customer’s data.', { status: 403, headers: noStore })
  const { id } = await params
  const confirmed = new URL(request.url).searchParams.get('confirmed') === 'yes'
  const file = await customerFile(id, { confirmed })
  if (!file) return new Response('This customer could not be found.', { status: 404, headers: noStore })
  await recordAction(db, staff, 'customer.downloaded', 'customer', id, confirmed ? { confirmed } : {})
  return new Response(file, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Disposition': `attachment; filename="personal-data-${istDateValue(new Date())}.html"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
