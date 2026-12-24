import { NextResponse, type NextRequest } from 'next/server'
import { IMAGE_MAX_BYTES, SLUG_PATTERN, imageDetailsSchema } from '@/lib/admin-products'
import { invalid, type AdminResult } from '@/lib/admin-result'
import { addImage, replaceImage } from '@/server/admin/images'
import { authorizeStaff } from '@/server/admin/session'
import { expireCatalogue } from '@/server/admin/shop-cache'
import { fromThisSite, readBody } from '@/server/admin/uploads'

/**
 * POST /admin/products/<slug>/photographs: uploads a photograph for a product, from the
 * product page's upload form (a multipart form sent with fetch). A route handler rather than a
 * Server Action, because a photograph can be up to 15 MB and Server Actions take 1 MB (raising
 * that limit would raise it for every action in the shop). src/proxy.ts leaves this address out,
 * so the body is not held in memory twice; the staff session and the role are checked here.
 *
 * With `replaces` (a photograph's id) and the file alone, the file takes that photograph's place. A
 * photograph sent again with its `formKey`, after a lost connection, is added once (src/server/once.ts).
 *
 * Answers with an AdminResult as JSON, as the office's Server Actions do: `{ ok: true, id,
 * message }`, or `{ ok: false, message, fieldErrors }` with the problem by field name (file,
 * alt, role, colourId, caption).
 */

/** The photograph and the form's other fields, with room for the multipart framing. */
const BODY_LIMIT = IMAGE_MAX_BYTES + 256 * 1024
const TOO_LARGE = 'The file is larger than 15 MB. Please upload a smaller photograph.'

function answer(result: AdminResult<object>, status = 200) {
  return NextResponse.json(result, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** The product's address from the path, or null for one no product could have ("%", "../x"). */
function productSlug(raw: string): string | null {
  let slug = raw
  try {
    slug = decodeURIComponent(raw)
  } catch {
    return null
  }
  return SLUG_PATTERN.test(slug) && slug.length <= 80 ? slug : null
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (!fromThisSite(request)) return answer({ ok: false, message: 'Please upload photographs from the office.' }, 403)
  const access = await authorizeStaff('products.edit')
  if (!access.ok) return answer(access, 403)
  const slug = productSlug((await params).slug)
  if (!slug) return answer({ ok: false, message: 'This product could not be found. Please go back to Products.' }, 404)

  const body = await readBody(request, BODY_LIMIT)
  if (!body) return answer({ ok: false, message: TOO_LARGE, fieldErrors: { file: TOO_LARGE } }, 413)
  let form: FormData
  try {
    form = await new Response(body, { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } }).formData()
  } catch {
    return answer({ ok: false, message: 'The upload was not completed. Please try again.' }, 400)
  }

  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) {
    const message = 'Choose a photograph to upload.'
    return answer({ ok: false, message, fieldErrors: { file: message } })
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const replaces = Number(form.get('replaces') ?? 0)
  if (replaces) {
    const replaced = await replaceImage(access.staff, slug, replaces, bytes)
    if (replaced.ok) expireCatalogue()
    return answer(replaced)
  }
  const details = imageDetailsSchema.safeParse({
    alt: form.get('alt') ?? '',
    caption: form.get('caption') ?? undefined,
    role: form.get('role') ?? undefined,
    colourId: form.get('colourId') ?? undefined,
  })
  if (!details.success) return answer(invalid(details.error))

  const result = await addImage(access.staff, slug, bytes, details.data, form)
  if (result.ok) expireCatalogue()
  return answer(result)
}
