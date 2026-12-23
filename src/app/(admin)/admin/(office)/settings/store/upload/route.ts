import { NextResponse, type NextRequest } from 'next/server'
import { BRAND_FILE_MAX_BYTES, BRAND_FILE_TOO_LARGE, isBrandFileKind } from '@/lib/site/brand-files'
import { storeBrandFile } from '@/server/admin/site/brand-files'
import { authorizeStaff } from '@/server/admin/session'
import { fromThisSite, readBody } from '@/server/admin/uploads'

/**
 * POST /admin/settings/store/upload: a logo or the icon chosen in Settings, Store details, as a
 * multipart form sent with fetch: `kind` (logo, logoDark or icon) and `file`. A route handler
 * rather than a Server Action, because a file can be up to 2 MB. Owners only (settings.edit).
 *
 * Answers `{ ok: true, value, note }`, the value for the settings form (the shop changes once the
 * settings are saved), or `{ ok: false, message }`.
 */

const BODY_LIMIT = BRAND_FILE_MAX_BYTES + 64 * 1024

function answer(result: { ok: boolean; message?: string }, status = 200) {
  return NextResponse.json(result, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return answer({ ok: false, message: 'Please upload the file from the office.' }, 403)
  const access = await authorizeStaff('settings.edit')
  if (!access.ok) return answer({ ok: false, message: access.message }, 403)
  const body = await readBody(request, BODY_LIMIT)
  if (!body) return answer({ ok: false, message: BRAND_FILE_TOO_LARGE }, 413)
  let form: FormData
  try {
    form = await new Response(body, { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } }).formData()
  } catch {
    return answer({ ok: false, message: 'The file was not uploaded completely. Please try again.' }, 400)
  }
  const kind = form.get('kind')
  const file = form.get('file')
  if (!isBrandFileKind(kind) || !(file instanceof File) || file.size === 0) return answer({ ok: false, message: 'Choose a file to upload.' }, 400)
  return answer(await storeBrandFile(kind, new Uint8Array(await file.arrayBuffer())))
}
