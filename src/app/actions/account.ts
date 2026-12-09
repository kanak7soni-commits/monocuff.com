'use server'

import { refresh } from 'next/cache'
import {
  deleteAddress,
  saveAddress,
  setDefaultAddress,
  updateDetails,
  type AddressesResult,
  type DetailsResult,
} from '@/server/account'

/**
 * The account pages' changes: details and communication choices, and saved addresses. Each checks
 * on the server that the customer is signed in and owns what is changed, and returns a typed result.
 */

export async function updateDetailsAction(input: unknown): Promise<DetailsResult> {
  const result = await updateDetails(input)
  if (result.ok) refresh()
  return result
}

export async function saveAddressAction(input: unknown): Promise<AddressesResult> {
  const result = await saveAddress(input)
  if (result.ok) refresh()
  return result
}

export async function deleteAddressAction(id: string): Promise<AddressesResult> {
  const result = await deleteAddress(id)
  if (result.ok) refresh()
  return result
}

export async function setDefaultAddressAction(id: string): Promise<AddressesResult> {
  const result = await setDefaultAddress(id)
  if (result.ok) refresh()
  return result
}
