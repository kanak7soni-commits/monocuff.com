import { HISTORY_SHEET, historyFileName } from '@/lib/admin-history'
import { sheetAsRead } from '@/lib/admin-newsletter'
import { recordAction } from '@/server/admin/audit'
import { staffDownload } from '@/server/admin/download'
import { exportHistory } from '@/server/admin/history'
import { db } from '@/server/db/client'
import { historyFilter } from '../filter'

/** GET /admin/history/export (the page's filters): the entries as a CSV file, for owners (history.view). Recorded in the history itself. */
export async function GET(request: Request): Promise<Response> {
  const params = Object.fromEntries(new URL(request.url).searchParams)
  return staffDownload(
    'history.view',
    async (staff) => {
      const { count, entries } = await exportHistory(historyFilter(params))
      await recordAction(db, staff, 'history.exported', 'history', 'list', { count })
      return { name: historyFileName(), csv: sheetAsRead(HISTORY_SHEET, entries) }
    },
    'Only owners can download the history.',
  )
}
