import { NextResponse, type NextRequest } from 'next/server'
import { IMAGE_MAX_BYTES } from '@/lib/admin-products'
import { invalid, type AdminResult } from '@/lib/admin-result'
import { mediaUploadSchema, nameFromFile } from '@/lib/site/media'
import { uploadPhotograph } from '@/server/admin/site/media'
import { authorizeStaff } from '@/server/admin/session'
import { fromThisSite, readBody } from '@/server/admin/uploads'

/**
 * POST /admin/site/photographs/upload: uploads a photograph to the library (Site, Photographs, and
 * the photograph picker's "Upload photograph"), as a multipart form sent with fetch: `file`,
 * `name` (its file's when there is none), `alt` (which may follow) and `credit`. A route handler rather than a Server Action, because a photograph can
 * be up to 15 MB; src/proxy.ts leaves this address out so the body is not held twice, and the staff
 * session and role are checked here (content.edit). Sent again with its `formKey`, after a lost
 * connection, it is added once (src/server/once.ts).
 *
 * Answers `{ ok: true, message, photo: { kind, id, src, width, height, name, alt, credit } }`, or
 * `{ ok: false, message, fieldErrors }` by field (file, name, alt, credit).
 */

const BODY_LIMIT = IMAGE_MAX_BYTES + 256 * 1024
const TOO_LARGE = 'The file is larger than 15 MB. Please upload a smaller photograph.'

function answer(result: AdminResult<object>, status = 200) {
  return NextResponse.json(result, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return answer({ ok: false, message: 'Please upload photographs from the office.' }, 403)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return answer(access, 403)
  const body = await readBody(request, BODY_LIMIT)
  if (!body) return answer({ ok: false, message: TOO_LARGE, fieldErrors: { file: TOO_LARGE } }, 413)
  let form: FormData
  try {
    form = await new Response(body, { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } }).formData()
  } catch {
    return answer({ ok: false, message: 'The photograph was not uploaded completely. Please try again.' }, 400)
  }
  const file = form.get('file')
  const details = mediaUploadSchema.safeParse({ name: form.get('name') || (file instanceof File ? nameFromFile(file.name) : ''), alt: form.get('alt') ?? '', credit: form.get('credit') ?? undefined })
  if (!(file instanceof File) || file.size === 0) {
    const message = 'Choose a photograph to upload.'
    const problems = details.success ? {} : invalid(details.error).fieldErrors
    return answer({ ok: false, message, fieldErrors: { ...problems, file: message } })
  }
  if (!details.success) return answer(invalid(details.error))
  return answer(await uploadPhotograph(access.staff, new Uint8Array(await file.arrayBuffer()), details.data, form))
}
