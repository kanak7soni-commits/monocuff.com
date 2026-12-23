'use server'

import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import type { AdminResult } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { acknowledgeComplaint, addComplaintNote, answerComplaint, recordComplaint, updateComplaint } from '@/server/admin/complaints'
import type { Permission } from '@/server/admin/permissions'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'

/* Shop, Complaints. Each step checks the permission here, then again in src/server/admin/complaints.ts. */

async function run(permission: Permission, form: FormData, step: (staff: StaffViewer, input: Record<string, FormDataEntryValue>) => Promise<AdminResult>): Promise<AdminResult> {
  const access = await authorizeStaff(permission)
  if (!access.ok) return access
  const result = await step(access.staff, formValues(form))
  if (result.ok) refresh()
  return result
}

/** Records a complaint and opens its page. */
export async function recordComplaintAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('complaints.record')
  if (!access.ok) return access
  const result = await recordComplaint(access.staff, formValues(form))
  if (result.ok) redirect(`/admin/complaints/${result.number}`)
  return result
}

export async function updateComplaintAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('complaints.record', form, updateComplaint)
}

export async function acknowledgeComplaintAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('complaints.record', form, acknowledgeComplaint)
}

export async function answerComplaintAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('complaints.answer', form, answerComplaint)
}

export async function addComplaintNoteAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('complaints.record', form, addComplaintNote)
}
