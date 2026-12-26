import 'server-only'

import { can, type Permission } from './permissions'
import { getStaff, type StaffViewer } from './session'

const refuse = (words: string, status: number) => new Response(words, { status, headers: { 'Cache-Control': 'no-store' } })

/** How many entries of a long list are read at a time, while its file is being sent. */
const AT_A_TIME = 2000
/** The most of a file handed on at once, in bytes. */
const PIECE = 256 * 1024

/** A list for a download: how many entries it has, and what the file says of them, some at a time. */
export interface LongList<Entry> {
  count: number
  entries: AsyncIterable<Entry[]>
}

/**
 * A list of any length. `keys` are all of its entries, in order, read before the file is begun: whatever
 * changes in the office meanwhile, none is left out or given twice. What the file says of them is read
 * some at a time as it is sent, so the server never holds all of a long list.
 */
export function longList<Key, Entry>(keys: readonly Key[], read: (some: Key[]) => Promise<Entry[]>): LongList<Entry> {
  async function* entries() {
    for (let at = 0; at < keys.length; at += AT_A_TIME) yield await read(keys.slice(at, at + AT_A_TIME))
  }
  return { count: keys.length, entries: entries() }
}

async function* inBytes(csv: string | AsyncIterable<string>): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder()
  // The byte order mark: a spreadsheet then reads ₹ and names in any script.
  yield encoder.encode('\uFEFF')
  for await (const text of typeof csv === 'string' ? [csv] : csv) {
    const bytes = encoder.encode(text)
    for (let at = 0; at < bytes.length; at += PIECE) yield bytes.subarray(at, at + PIECE)
  }
}

/**
 * Answers a download from the office: who is signed in and their permission are checked here, as for
 * any office page, then `make` reads the rows, writes its audit entry and gives the file. Never cached.
 * The file is sent piece by piece: a host can refuse an answer of a few megabytes given whole. Should
 * something fail on the way, the browser says that the download failed; a file never ends early in silence.
 */
export async function staffDownload(
  permission: Permission,
  make: (staff: StaffViewer) => Promise<{ name: string; csv: string | AsyncIterable<string> }>,
  refusal = 'Only managers and owners can download this file.',
): Promise<Response> {
  const staff = await getStaff()
  if (!staff || staff.mustChangePassword) return refuse('Please sign in to the office.', 401)
  if (!can(staff.role, permission)) return refuse(refusal, 403)
  const { name, csv } = await make(staff)
  const pieces = inBytes(csv)
  const file = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await pieces.next()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    async cancel() {
      await pieces.return(undefined)
    },
  })
  return new Response(file, {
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
