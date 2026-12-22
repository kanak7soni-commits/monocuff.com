import { oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import { productsCsv, productsFileName } from '@/lib/product-sheet'
import { can } from '@/server/admin/permissions'
import { getStaff } from '@/server/admin/session'
import { productSheet } from '@/server/admin/spreadsheet'

/**
 * GET /admin/products/spreadsheet/file (?q, category, status, stock, new-in as on the list): every size of
 * the products listed as a CSV file, to read, or to change and upload again. Everyone in the office
 * sees prices and stock, so everyone may download it. Never cached.
 */
export async function GET(request: Request): Promise<Response> {
  const staff = await getStaff()
  if (!staff || staff.mustChangePassword) return new Response('Please sign in to the office.', { status: 401, headers: { 'Cache-Control': 'no-store' } })
  if (!can(staff.role, 'products.view')) return new Response('You cannot view products.', { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const params: SearchParamsRecord = Object.fromEntries(new URL(request.url).searchParams)
  const category = param(params, 'category')
  const rows = await productSheet({
    q: param(params, 'q'),
    categoryId: category && /^\d{1,9}$/.test(category) ? Number(category) : undefined,
    status: oneOf(params, 'status', ['draft', 'active', 'archived'] as const),
    stock: oneOf(params, 'stock', ['sold_out', 'low'] as const),
    newIn: oneOf(params, 'new-in', ['in', 'out'] as const),
  })
  return new Response(`\uFEFF${productsCsv(rows)}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${productsFileName()}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
