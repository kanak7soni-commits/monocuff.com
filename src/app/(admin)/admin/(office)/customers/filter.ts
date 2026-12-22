import { CUSTOMER_FILTER_VALUES } from '@/lib/admin-customers'
import { oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import type { CustomerFilter } from '@/server/admin/customers'

/** The list's filters as its address holds them, for the page and its download. */
export function customerFilter(params: SearchParamsRecord): CustomerFilter {
  return {
    q: param(params, 'q'),
    kind: oneOf(params, 'kind', CUSTOMER_FILTER_VALUES.kind) as CustomerFilter['kind'],
    orders: oneOf(params, 'orders', CUSTOMER_FILTER_VALUES.orders),
    spent: oneOf(params, 'spent', CUSTOMER_FILTER_VALUES.spent),
    last: oneOf(params, 'last', CUSTOMER_FILTER_VALUES.last),
    newsletter: oneOf(params, 'newsletter', CUSTOMER_FILTER_VALUES.newsletter),
  }
}
