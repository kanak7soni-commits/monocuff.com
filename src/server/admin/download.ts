import 'server-only'

import { can, type Permission } from './permissions'
import { getStaff, type StaffViewer } from './session'

const refuse = (words: string, status: number) => new Response(words, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * Answers a download from the office: who is signed in and their permission are checked here, as for
 * any office page, then `make` reads the rows, writes its audit entry and gives the file. A CSV file
 * starts with a byte order mark, so a spreadsheet reads ₹ and names in any script. Never cached.
 */
export async function staffDownload(permission: Permission, make: (staff: StaffViewer) => Promise<{ name: string; csv: string }>): Promise<Response> {
  const staff = await getStaff()
  if (!staff || staff.mustChangePassword) return refuse('Please sign in to the office.', 401)
  if (!can(staff.role, permission)) return refuse('Only managers and owners can download this file.', 403)
  const { name, csv } = await make(staff)
  return new Response(`\uFEFF${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

/** What a download was narrowed by, for its audit entry: the filters that are in use. */
export function applied(filter: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(filter).filter(([, value]) => value !== undefined && value !== null && value !== ''))
}
