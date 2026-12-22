import { dateParam } from '@/lib/admin-query'
import { salesByDateCsv, salesByProductCsv } from '@/lib/office-downloads'
import { listedBy, salesPeriod } from '@/lib/sales-figures'
import { recordAction } from '@/server/admin/audit'
import { staffDownload } from '@/server/admin/download'
import { salesByDate, salesByProduct } from '@/server/admin/figures'
import { db } from '@/server/db/client'

/**
 * GET /admin/sales/export?from=2026-10-01&to=2026-10-31&part=product (or part=date): the Sales figures of
 * these dates as a spreadsheet, a row for each size, or for each day or month. Managers and owners
 * (figures.view); each download is in the audit log.
 */
export async function GET(request: Request): Promise<Response> {
  const params = Object.fromEntries(new URL(request.url).searchParams)
  return staffDownload('figures.view', async (staff) => {
    const period = salesPeriod({ from: dateParam(params, 'from'), to: dateParam(params, 'to') }, new Date())
    const part = params.part === 'date' ? listedBy(period) : 'product'
    const csv = part === 'product' ? salesByProductCsv(await salesByProduct(period)) : salesByDateCsv((await salesByDate(period)).rows)
    await recordAction(db, staff, 'order.figures_exported', 'order', 'figures', { ...period, part })
    return { name: `sales-by-${part}-${period.from}-to-${period.to}.csv`, csv }
  })
}
