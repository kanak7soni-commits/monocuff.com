import { CUSTOMER_FILTER_VALUES } from '@/lib/admin-customers'
import { oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import { can, type StaffRole } from '@/server/admin/permissions'
import type { CustomerFilter } from '@/server/admin/customers'

/** The list's filters as its address holds them, for the page and its download. What a customer spent is a filter only for those who may see it (figures.view). */
export function customerFilter(params: SearchParamsRecord, role: StaffRole): CustomerFilter {
  return {
    q: param(params, 'q'),
    kind: oneOf(params, 'kind', CUSTOMER_FILTER_VALUES.kind) as CustomerFilter['kind'],
    orders: oneOf(params, 'orders', CUSTOMER_FILTER_VALUES.orders),
    spent: can(role, 'figures.view') ? oneOf(params, 'spent', CUSTOMER_FILTER_VALUES.spent) : undefined,
    last: oneOf(params, 'last', CUSTOMER_FILTER_VALUES.last),
    newsletter: oneOf(params, 'newsletter', CUSTOMER_FILTER_VALUES.newsletter),
  }
}
