/** Whose an order is, by the names it was given for delivery and billing: `customersAddress` (src/lib/given-name.ts) and `OWN_ADDRESS`, which says the same in SQL. */
export const WHOSE_ORDER: { delivered: string; billed: string; gstin?: string; own: 'delivered' | 'billed' }[] = [
  // Sent to somebody else.
  { delivered: 'Nikhil Menon', billed: 'Farida Khan', own: 'billed' },
  { delivered: 'Mr Vikram Shah', billed: 'Mr Arjun Mehta', own: 'billed' },
  { delivered: 'Dr. Vikram Shah', billed: 'Dr. Arjun Mehta', own: 'billed' },
  { delivered: 'Vikram Shah', billed: 'Meera Shah', own: 'billed' },
  { delivered: 'Md Imran Khan', billed: 'Md. Salman Khan', own: 'billed' },
  { delivered: 'Ram Shah', billed: 'Ramesh Shah', own: 'billed' },
  { delivered: 'श्री विक्रम शाह', billed: 'श्री अर्जुन मेहता', own: 'billed' },
  { delivered: 'Acme Textiles Pvt Ltd', billed: 'Ananya Rao', own: 'billed' },
  // One person, whose name is written in two ways.
  { delivered: 'Ananya Rao', billed: 'ananya rao', own: 'delivered' },
  { delivered: 'Ananya Rao', billed: 'Ms Ananya Rao', own: 'delivered' },
  { delivered: 'Ananya Rao', billed: 'Ananya Rao Menon', own: 'delivered' },
  { delivered: 'Ananya Rao', billed: 'A Rao', own: 'delivered' },
  { delivered: 'Ananya Rao', billed: 'Mrs. A.Rao', own: 'delivered' },
  { delivered: 'Ananya Rao', billed: 'Rao, Ananya', own: 'delivered' },
  { delivered: 'Venkatesh R', billed: 'R. Venkatesh', own: 'delivered' },
  { delivered: 'Mohd Imran', billed: 'Imran Khan', own: 'delivered' },
  // A company is billed.
  { delivered: 'Ananya Rao', billed: 'Rao Fabrics', gstin: '27AAPFU0939F1ZV', own: 'delivered' },
  { delivered: 'Ananya Rao', billed: 'Acme Textiles Pvt. Ltd.', own: 'delivered' },
  { delivered: 'Ananya Rao', billed: 'M/s Acme', own: 'delivered' },
  { delivered: 'Ananya Rao', billed: 'Shah & Sons', own: 'delivered' },
]
