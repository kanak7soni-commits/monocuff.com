'use server'

import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import type { AdminResult } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { addCustomerNote, addOrderToCustomer, editCustomer, eraseByStaff, findOrderToAdd, type OrderToAdd, setCustomerCod, withdrawConsent } from '@/server/admin/customer-changes'
import type { Permission } from '@/server/admin/permissions'
import { clearSampleData } from '@/server/admin/sample-data'
import { authorizeStaff, type StaffViewer } from '@/server/admin/session'
import { sameAnswer } from '@/server/once'

/*
 * What staff change on a customer's page (src/app/(admin)/admin/(office)/customers/[id]). Each step
 * checks who is signed in and their permission here, then again in src/server/admin/customer-changes.ts;
 * a form sent again after a lost connection is given the answer it had (src/server/once.ts).
 */

async function run(permission: Permission, form: FormData, step: (staff: StaffViewer, input: Record<string, FormDataEntryValue>) => Promise<AdminResult>): Promise<AdminResult> {
  const access = await authorizeStaff(permission)
  if (!access.ok) return access
  let result: AdminResult
  try {
    result = await sameAnswer(form, () => step(access.staff, formValues(form)))
  } catch (error) {
    console.error('[admin/customers] a step failed', error)
    return { ok: false, message: 'Your changes could not be saved. Please try again.' }
  }
  if (result.ok) refresh()
  return result
}

/** Edit customer (customers.edit): name, mobile number and email address, with the reason. */
export async function editCustomerAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('customers.edit', form, editCustomer)
}

/** Offer cash on delivery to this customer, or stop (customers.edit). */
export async function setCustomerCodAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('customers.edit', form, setCustomerCod)
}

/** Unsubscribe the customer, or stop WhatsApp updates, at their request (customers.edit). */
export async function withdrawConsentAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('customers.edit', form, withdrawConsent)
}

/** Add an internal note on the customer (orders.note). */
export async function addCustomerNoteAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('orders.note', form, addCustomerNote)
}

/** The order to add to an account, to check before it is added (customers.edit). */
export async function findOrderToAddAction(customer: string, number: string): Promise<AdminResult<{ order: OrderToAdd }>> {
  const access = await authorizeStaff('customers.edit')
  if (!access.ok) return access
  try {
    return await findOrderToAdd(access.staff, { customer, number })
  } catch (error) {
    console.error('[admin/customers] an order could not be looked up', error)
    return { ok: false, message: 'The order could not be looked up. Please try again.' }
  }
}

/** Add an order to this account (customers.edit). */
export async function addOrderToCustomerAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  return run('customers.edit', form, addOrderToCustomer)
}

/** Close the account and erase the data (customers.edit). The page is gone after it, so it leads back to the list. */
export async function eraseCustomerAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const result = await run('customers.edit', form, eraseByStaff)
  if (result.ok) redirect('/admin/customers?erased=1')
  return result
}

/** Clear the sample orders and customers (settings.edit, owners), from Settings, Store details. */
export async function clearSampleDataAction(): Promise<AdminResult> {
  return run('settings.edit', new FormData(), clearSampleData)
}
