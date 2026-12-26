import type { SearchParamsRecord } from '@/lib/admin-query'
import { sheetAsRead } from '@/lib/admin-newsletter'
import { downloadName, ORDERS_SHEET } from '@/lib/office-downloads'
import { recordAction } from '@/server/admin/audit'
import { applied, staffDownload } from '@/server/admin/download'
import { exportOrders } from '@/server/admin/order-export'
import { orderFilterFrom } from '@/server/admin/orders'
import { db } from '@/server/db/client'

/**
 * GET /admin/orders/export: the orders the list's filters find, or those ticked (?orders=), a row each,
 * to open in a spreadsheet. Managers and owners (orders.export). Each download is in the audit log, as
 * it holds personal data.
 */
export async function GET(request: Request): Promise<Response> {
  return staffDownload('orders.export', async (staff) => {
    const params: SearchParamsRecord = Object.fromEntries(new URL(request.url).searchParams)
    const filter = orderFilterFrom(params)
    const { count, entries } = await exportOrders(filter)
    await recordAction(db, staff, 'order.exported', 'order', 'list', {
      count,
      ...applied({ ...filter, sort: undefined, numbers: undefined, ticked: filter.numbers?.length }),
    })
    return { name: downloadName('orders'), csv: sheetAsRead(ORDERS_SHEET, entries) }
  })
}
