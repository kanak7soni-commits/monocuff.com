import { oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import { productsCsv, productsFileName } from '@/lib/product-sheet'
import { staffDownload } from '@/server/admin/download'
import { productSheet } from '@/server/admin/spreadsheet'

/**
 * GET /admin/products/spreadsheet/file (?q, category, status, stock, new-in as on the list): every size of
 * the products listed as a CSV file, to read, or to change and upload again. Everyone in the office
 * sees prices and stock, so everyone may download it.
 */
export async function GET(request: Request): Promise<Response> {
  const params: SearchParamsRecord = Object.fromEntries(new URL(request.url).searchParams)
  const category = param(params, 'category')
  return staffDownload(
    'products.view',
    async () => {
      const rows = await productSheet({
        q: param(params, 'q'),
        categoryId: category && /^\d{1,9}$/.test(category) ? Number(category) : undefined,
        status: oneOf(params, 'status', ['draft', 'active', 'archived'] as const),
        stock: oneOf(params, 'stock', ['sold_out', 'low'] as const),
        newIn: oneOf(params, 'new-in', ['in', 'out'] as const),
      })
      return { name: productsFileName(), csv: productsCsv(rows) }
    },
    'You cannot view products.',
  )
}
