import { describe, expect, it } from 'vitest'
import { historyDetail, HISTORY_SECTIONS, HISTORY_SHEET } from '@/lib/admin-history'
import { sheetCsv } from '@/lib/admin-newsletter'
import { browserName } from '@/lib/admin-staff'
import { acknowledgeBy, answerBy, answerDue, complaintDue, complaintNumberFor, complaintState, isComplaintNumber } from '@/lib/complaints'
import { generateRecoveryCode } from '@/lib/staff-account'

describe('the browsers staff are signed in on', () => {
  it('are named as people know them', () => {
    const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
    expect(browserName(windows)).toBe('Chrome on Windows')
    expect(browserName(`${windows} Edg/141.0.0.0`)).toBe('Edge on Windows')
    expect(browserName('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone')
    expect(browserName('Mozilla/5.0 (Linux; Android 16; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/132.0.0.0 Mobile Safari/537.36')).toBe('Samsung Internet on Android')
    expect(browserName(null)).toBe('Unknown browser')
    expect(browserName('curl/8.0')).toBe('Unknown browser')
  })
})

describe('recovery codes', () => {
  it('are three groups of four plain characters, and never the same twice', () => {
    const codes = Array.from({ length: 50 }, generateRecoveryCode)
    for (const code of codes) expect(code).toMatch(/^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){2}$/)
    expect(new Set(codes).size).toBe(50)
  })
})

describe('the history', () => {
  it('files every kind of entry under one section', () => {
    const entities = HISTORY_SECTIONS.flatMap((s) => s.entities as readonly string[])
    expect(new Set(entities).size).toBe(entities.length)
  })

  it('says what changed in words, and never shows a customer’s details', () => {
    expect(historyDetail('customer', 'customer.updated', { changed: ['mobile', 'email'], reason: 'Asked by telephone' })).toBe('Changed: mobile number, email address. Reason: Asked by telephone')
    expect(historyDetail('subscriber', 'subscriber.exported', { count: 1 })).toBe('1 address.')
    expect(historyDetail('order', 'order.figures_exported', { from: '2026-10-01', to: '2026-10-31', part: 'product' })).toBe('By product, 1 to 31 October 2026.')
    expect(historyDetail('order', 'order.figures_exported', { from: '2026-04-01', to: '2026-10-31', part: 'month' })).toBe('By month, 1 April to 31 October 2026.')
    expect(historyDetail('staff', 'staff.updated', { nameFrom: 'Neha', nameTo: 'Neha Kulkarni' })).toBe('Name from Neha to Neha Kulkarni.')
    expect(historyDetail('order', 'order.shipped', { carrier: 'Delhivery', awb: '77' })).toBe('Delhivery, AWB 77.')
    expect(historyDetail('page', 'page.published', { version: 3 })).toBeNull()
  })

  it('says what changed in the catalogue, in stock and in sending, in the words of their screens', () => {
    expect(historyDetail('product', 'product.updated', { changed: ['summary', 'care'] })).toBe('Summary and care.')
    expect(historyDetail('product', 'product.published', {})).toBeNull()
    expect(historyDetail('variant', 'variant.updated', { size: { from: '38', to: '39' } })).toBe('Size 38 renamed to 39.')
    expect(historyDetail('variant', 'stock.adjusted', { reason: 'received', from: 4, to: 24, note: 'Second delivery' })).toBe('Received: 4 to 24. Second delivery.')
    expect(historyDetail('category', 'category.updated', { changed: { name: { from: 'Casual', to: 'Casual shirts' }, newProduct: { from: null, to: null } } })).toBe('Changed: name, new products.')
    expect(historyDetail('fabric', 'fabric.hidden', {})).toBeNull()
    expect(historyDetail('address', 'address.added', { to: '/men/sale' })).toBe('Opens /men/sale.')
    expect(historyDetail('message', 'message.sent_again', { sent: false })).toBe('It could not be sent.')
    expect(historyDetail('message', 'message.sent_again', { sent: true })).toBeNull()
    expect(historyDetail('message', 'message.waiting_sent', { sent: 1, waiting: 3 })).toBe('1 message sent, 3 still waiting.')
  })

  it('downloads with the day and time in India', () => {
    const file = sheetCsv(HISTORY_SHEET, [{ at: new Date('2026-10-28T20:00:00Z'), person: 'Priya Nair', what: 'Price changed', subject: 'The Oxford Shirt', detail: null }])
    expect(file.split('\r\n')[1]).toBe('2026-10-29,1:30 am,Priya Nair,Price changed,The Oxford Shirt,')
  })
})

describe('a complaint’s two dates', () => {
  const at = (value: string) => new Date(`${value}+05:30`)
  const received = at('2027-01-31T10:12:00')

  it('are 48 hours and one month after it was received, in India', () => {
    expect(acknowledgeBy(received)).toEqual(at('2027-02-02T10:12:00'))
    expect(answerBy(received)).toEqual(at('2027-02-28T10:12:00'))
    expect(answerBy(at('2026-12-05T00:30:00'))).toEqual(at('2027-01-05T00:30:00'))
  })

  it('promise the answer until the end of its day', () => {
    expect(answerDue({ receivedAt: received }, at('2027-02-28T23:30:00'))).toEqual(at('2027-02-28T10:12:00'))
    expect(answerDue({ receivedAt: received }, at('2027-03-01T00:00:00'))).toBeNull()
  })

  it('say what is due next, and when it is late', () => {
    const open = { receivedAt: received, acknowledgedAt: null, answeredAt: null }
    expect(complaintDue(open, at('2027-02-01T09:00:00'))).toEqual({ text: 'Acknowledge by 2 February, 10:12 am', late: false })
    expect(complaintDue(open, at('2027-02-03T09:00:00'))).toEqual({ text: 'Acknowledgement was due yesterday, 10:12 am', late: true })
    const told = { ...open, acknowledgedAt: received }
    expect(complaintDue(told, at('2027-02-03T09:00:00'))).toEqual({ text: 'Answer by 28 February, 10:12 am', late: false })
    expect(complaintState({ ...told, answeredAt: received })).toBe('answered')
    expect(complaintDue({ ...told, answeredAt: received }, received)).toBeNull()
  })

  it('and its reference number', () => {
    expect(complaintNumberFor(7)).toBe('GR-0007')
    expect(isComplaintNumber('GR-0007')).toBe(true)
    expect(isComplaintNumber('SF-0007')).toBe(false)
  })
})
