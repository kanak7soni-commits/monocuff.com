/**
 * Where parcels are sent from and sent back to (Settings, Contact and legal): the shop's address for
 * parcels and returns with its telephone, or the registered office and customer care while those are
 * blank. Always read from the settings of today, never from an order: a parcel goes to where the
 * shop is now. Pure.
 */

import type { ContactSettings, SiteSettings } from './settings'

type Shop = Pick<SiteSettings, 'store' | 'contact'>

/** The address, and the telephone a courier asks for. */
export function parcelAddress({ parcels, registeredOffice, clientServices }: Pick<ContactSettings, 'parcels' | 'registeredOffice' | 'clientServices'>): { address: string; phone: string } {
  // Written with a full stop at its end, it would stop the sentence it is put into.
  return { address: (parcels.address || registeredOffice).replace(/[.,\s]+$/, ''), phone: parcels.phone || clientServices.phone }
}

/** Who a parcel is addressed to: the name customers and couriers know, then the legal name, unless that begins with it ("Stitchford Clothing Private Limited"). */
export function addressee({ store: { name }, contact: { legalName } }: Shop): string {
  return legalName.toLowerCase().startsWith(name.toLowerCase()) ? legalName : `${name}, ${legalName}`
}

/** Where a customer sends a return, within a sentence: "Stitchford Clothing Private Limited, 14 Mill Road, Bhiwandi 421302 (telephone +91 22 4000 1234)". */
export function returnAddress(shop: Shop): string {
  const { address, phone } = parcelAddress(shop.contact)
  return `${addressee(shop)}, ${address} (telephone ${phone})`
}

/** The most characters the legal name and the address take together on an address label, beside the customer's own address and any instructions. */
const LABEL_ROOM = 220

/** "If undelivered, return to" on an address label: the store's name, then the legal name where there is room for it. */
export function returnLabel(shop: Shop): { name: string; legalName: string | null; address: string; phone: string } {
  const { store: { name }, contact: { legalName } } = shop
  const { address, phone } = parcelAddress(shop.contact)
  const shown = legalName.toLowerCase() !== name.toLowerCase() && legalName.length + address.length <= LABEL_ROOM
  return { name, legalName: shown ? legalName : null, address, phone }
}
