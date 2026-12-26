import { describe, expect, it } from 'vitest'
import { customerFilter } from '@/app/(admin)/admin/(office)/customers/filter'
import { customerDataPage, customerRef, customersCsv, guestRef, maskedMobile } from '@/lib/admin-customers'
import { withoutCash } from '@/lib/pay-methods'
import { rupees } from '@/lib/money'
import { whatsappChat } from '@/lib/whatsapp'

describe('a customer’s address in the office', () => {
  it('is an account’s id or a guest’s mobile number, and nothing else', () => {
    expect(customerRef('6F9619FF-8B86-4D11-B42D-00C04FC964FF')).toEqual({ kind: 'account', id: '6f9619ff-8b86-4d11-b42d-00c04fc964ff' })
    expect(customerRef(guestRef('+919900100001'))).toEqual({ kind: 'guest', mobile: '+919900100001' })
    for (const wrong of ['', 'new', '9900100001', '911234567890', '+919900100001', null, 7]) expect(customerRef(wrong)).toBeNull()
  })

  it('hides a number that is no longer kept', () => {
    expect(maskedMobile('+919900100001')).toBe('+91 99••• ••001')
  })
})

describe('the customer list as a file', () => {
  const rows: Parameters<typeof customersCsv>[0] = [
    { kind: 'guest', name: '=HYPERLINK("x")', mobile: '+919900100001', email: 'a@example.in', city: 'Pune', orders: 2, spent: rupees(4999.5), lastOrderAt: new Date('2026-10-28T20:00:00Z'), joinedAt: new Date('2026-10-01T06:00:00Z'), newsletter: true },
  ]

  it('has one row a customer, amounts in rupees, and nothing a spreadsheet runs', () => {
    const [head, row] = customersCsv(rows, { spent: true }).split('\r\n')
    expect(head).toBe('Name,Mobile,Email address,City,Customer,Orders,Amount spent (₹),Last order,Customer since,Newsletter')
    // Ten digits, as in the orders' and returns' downloads: the files can be matched by it.
    expect(row).toContain(',9900100001,a@example.in,Pune,Guest,2,4999.5,2026-10-29,2026-10-01,Subscribed')
    expect(row!.startsWith('=')).toBe(false)
  })

  it('leaves out what each spent for a role that may not see the shop’s takings, as the list does', () => {
    const [head, row] = customersCsv(rows, { spent: false }).split('\r\n')
    expect(head).toBe('Name,Mobile,Email address,City,Customer,Orders,Last order,Customer since,Newsletter')
    expect(row).toContain('Guest,2,2026-10-29,')
    const asked = { q: 'Meera', spent: '25000', orders: '2' }
    expect(customerFilter(asked, 'manager')).toMatchObject(asked)
    expect(customerFilter(asked, 'assistant')).toMatchObject({ q: 'Meera', spent: undefined, orders: '2' })
  })
})

describe('a customer’s own data', () => {
  it('is one page, with what the customer wrote as text', () => {
    const page = customerDataPage({
      shop: 'Stitchford',
      name: 'Meera <b>Iyer</b>',
      prepared: '29 October 2026',
      contact: 'care@example.in',
      sections: [
        { title: 'Details', facts: [['Name', '<script>alert(1)</script>']] },
        { title: 'Orders', head: ['Order'], rows: [['SF-0401']], empty: 'None.' },
        { title: 'Reviews', head: ['Product'], rows: [], empty: 'None.' },
      ],
    })
    expect(page).not.toContain('<script>')
    expect(page).not.toContain('<b>')
    expect(page).toContain('<td>SF-0401</td>')
    expect(page).toContain('<h2>Reviews</h2>\n<p>None.</p>')
  })

  it('divides only a word too long for a column, so that the last columns stay on the paper', () => {
    const table = (cell: string) => customerDataPage({ shop: 'Stitchford', name: 'Meera Iyer', prepared: '', contact: '', sections: [{ title: 'Orders', head: ['Address'], rows: [[cell]], empty: '' }] })
    const ordinary = 'Flat 4, Kanchanjunga Apartments,\nThiruvananthapuram 695001'
    expect(table(ordinary)).toContain(`<td>${ordinary}</td>`)
    expect(table(`https://<${'a'.repeat(24)} b`)).toContain(`<td>https:&#47;&#47;&#60;${'a'.repeat(15)}<wbr>${'a'.repeat(9)} b</td>`.replaceAll('&#47;', '/'))
    // Between the letters of an Indian script it would part a letter from its vowel sign.
    const review = 'எதிர்பார்த்துக்கொண்டிருந்ததைவிட நல்ல துணி.'
    expect(table(review)).toContain(`<td>${review}</td>`)
  })
})

describe('small rules', () => {
  it('takes cash on delivery away only while another way is left', () => {
    expect(withoutCash(['upi', 'cod'])).toEqual(['upi'])
    expect(withoutCash(['cod'])).toEqual(['cod'])
  })

  it('opens WhatsApp to the number, with the text ready', () => {
    expect(whatsappChat('+919900100001')).toBe('https://wa.me/919900100001')
    expect(whatsappChat('+919900100001', 'Order SF-0401 & more')).toBe('https://wa.me/919900100001?text=Order%20SF-0401%20%26%20more')
  })
})
