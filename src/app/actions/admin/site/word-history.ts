'use server'

import { z } from 'zod'
import { refused } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { authorizeStaff } from '@/server/admin/session'
import type { SiteResult } from '@/server/admin/site/engine'
import { putWordBack } from '@/server/admin/site/word-history'
import { done, RELOAD } from './shared'

const fields = z.object({
  entity: z.enum(['category', 'fabric', 'collection']),
  entityId: z.string().min(1).max(120),
  entry: z.coerce.number().int().positive(),
  field: z.string().regex(/^[a-zA-Z]{1,40}$/),
})

/** Puts a name or text of a category, a fabric or a collection back as it was before an entry (`entry`) of its History. */
export async function putWordBackAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const sent = fields.safeParse(formValues(form))
  if (!sent.success) return refused(RELOAD)
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const { entity, entityId, entry, field } = sent.data
  return done(form, () => putWordBack(access.staff, entity, entityId, entry, field))
}
