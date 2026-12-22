/** What the office can be emailed about (Settings, Office notices): each a switch for each address. */
export const OFFICE_NOTICES = [
  { key: 'newOrder', kind: 'order', label: 'New order', hint: 'An order is confirmed.' },
  { key: 'returnBooked', kind: 'return', label: 'Return booked', hint: 'A customer or a member of staff books a return.' },
  { key: 'refundDue', kind: 'refund', label: 'Refund to pay', hint: 'A return is received, or a payment has to be refunded.' },
  { key: 'soldOut', kind: 'sold-out', label: 'Size sold out', hint: 'An order takes the last of a size.' },
] as const
export type OfficeNotice = (typeof OFFICE_NOTICES)[number]
export type OfficeNoticeKey = OfficeNotice['key']
/** The kinds as the message store names them: "office-order". */
export type OfficeNoticeKind = OfficeNotice['kind']
