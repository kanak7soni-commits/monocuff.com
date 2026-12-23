'use server'

import { refresh } from 'next/cache'
import type { AdminResult } from '@/lib/admin-result'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'
import { addStaff, changeStaffRole, deactivateStaff, reactivateStaff, resetStaffPassword, signOutStaffDevice, updateStaff, type WithPassword } from '@/server/admin/staff'

/*
 * Staff accounts (src/app/(admin)/admin/(office)/staff), owners only (`staff.manage`). Each action
 * checks who is signed in and their permission here, then again in the server function
 * (src/server/admin/staff.ts), which validates the form, checks the rules with the owners' rows
 * locked and writes the audit entry in the same transaction. Adding, resetting a password and
 * reactivating return the temporary password once, for the owner to pass on; it is never stored
 * or logged in the clear.
 *
 * Every action has the office forms' shape: (previous result, the form's fields) → result.
 */

type Step<Extra extends object> = (staff: StaffViewer, input: Record<string, string>) => Promise<AdminResult<Extra>>

/** The form's text fields, by name. */
function fieldsOf(form: FormData): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, value] of form) if (typeof value === 'string' && !(name in out)) out[name] = value
  return out
}

async function run<Extra extends object = object>(form: FormData, step: Step<Extra>): Promise<AdminResult<Extra>> {
  const access = await authorizeStaff('staff.manage')
  if (!access.ok) return access
  let result: AdminResult<Extra>
  try {
    result = await step(access.staff, fieldsOf(form))
  } catch (error) {
    console.error('[admin/staff] a change failed', error instanceof Error ? error.message : 'unknown error')
    return { ok: false, message: 'Your changes could not be saved. Please try again.' }
  }
  if (result.ok) refresh()
  return result
}

/** Add a staff member: name, email address and role. Returns their temporary password once. */
export async function addStaffAction(_previous: AdminResult<WithPassword> | null, form: FormData): Promise<AdminResult<WithPassword>> {
  return run(form, (staff, input) => addStaff(staff, input))
}

/** Change a staff member's role. */
export async function changeStaffRoleAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run(form, (staff, input) => changeStaffRole(staff, input))
}

/** Deactivate a staff member and sign them out everywhere. */
export async function deactivateStaffAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run(form, (staff, input) => deactivateStaff(staff, input))
}

/** Reactivate a staff member with a new temporary password (returned once). */
export async function reactivateStaffAction(_previous: AdminResult<WithPassword> | null, form: FormData): Promise<AdminResult<WithPassword>> {
  return run(form, (staff, input) => reactivateStaff(staff, input))
}

/** Give a staff member a new temporary password (returned once) and sign them out everywhere. */
export async function resetStaffPasswordAction(_previous: AdminResult<WithPassword> | null, form: FormData): Promise<AdminResult<WithPassword>> {
  return run(form, (staff, input) => resetStaffPassword(staff, input))
}

/** Change a staff member's name or email address. */
export async function updateStaffAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run(form, (staff, input) => updateStaff(staff, input))
}

/** Sign a staff member out on one device. */
export async function signOutStaffDeviceAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run(form, (staff, input) => signOutStaffDevice(staff, input))
}
