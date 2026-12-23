'use server'

import { refresh, revalidateTag } from 'next/cache'
import { isOrderNumber } from '@/lib/ids'
import {
  addOrder,
  deleteAddress,
  saveAddress,
  setDefaultAddress,
  updateDetails,
  type AddOrderResult,
  type AddressesResult,
  type DetailsResult,
} from '@/server/account'
import { cancelOwnOrder, type CancelOnlineResult } from '@/server/cancel-online'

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

/** Add an order placed without signing in, by its number. */
export async function addOrderAction(number: string): Promise<AddOrderResult> {
  const result = await addOrder(number)
  if (result.ok) refresh()
  return result
}

/** Cancel an order until it is packed, while the shop allows it (Settings, Policies). */
export async function cancelOwnOrderAction(number: string): Promise<CancelOnlineResult> {
  if (!isOrderNumber(number)) return { ok: false, message: 'We could not find this order. Please reload the page and try again.' }
  const result = await cancelOwnOrder(number)
  if (result.ok) {
    revalidateTag('stock', 'max')
    refresh()
  }
  return result
}
