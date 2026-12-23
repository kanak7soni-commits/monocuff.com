import { HISTORY_SECTIONS } from '@/lib/admin-history'
import { dateParam, oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import type { HistoryFilter } from '@/server/admin/history'

/** The filters as the page's address holds them, for the page and its download. */
export function historyFilter(params: SearchParamsRecord): HistoryFilter {
  const person = param(params, 'person')
  return {
    person: person && /^[0-9a-f-]{36}$/i.test(person) ? person : undefined,
    section: oneOf(params, 'section', HISTORY_SECTIONS.map((s) => s.value)),
    from: dateParam(params, 'from'),
    to: dateParam(params, 'to'),
  }
}
