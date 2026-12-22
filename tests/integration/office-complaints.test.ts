import { execSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { actor, place, sent, variant } from './office-orders'
import { istDateTimeValue } from '@/lib/admin-orders'
import { acknowledgeComplaint, addComplaintNote, answerComplaint, complaintCounts, getComplaint, listComplaints, recordComplaint, updateComplaint } from '@/server/admin/complaints'
import { messagesAbout, writeToCustomer } from '@/server/admin/messages'
import { overviewWork } from '@/server/admin/overview'
import { customerPerson, stillNeeded } from '@/server/customer-data'
import { db } from '@/server/db/client'

/* Shop, Complaints: recorded, acknowledged with a reference number, and answered. */

const words = 'The shirt I received has a torn cuff, and I have written twice.'
const received = () => istDateTimeValue(new Date(Date.now() - 3_600_000))
const input = (extra: object = {}) => ({ name: 'Meera Iyer', mobile: '', email: 'meera@example.in', order: '', channel: 'email', received: received(), words, ...extra })

beforeAll(() => {
  execSync('npx tsx scripts/migrate.ts && npx tsx scripts/seed.ts', { env: process.env, stdio: 'pipe' })
})

describe('a complaint', () => {
  it('is checked before it is recorded', async () => {
    const neha = await actor('assistant')
    expect(await recordComplaint(neha, input({ email: '' }))).toMatchObject({ ok: false, fieldErrors: { mobile: expect.stringContaining('Enter a mobile number or an email address') } })
    expect(await recordComplaint(neha, input({ order: 'SF-9999', received: istDateTimeValue(new Date(Date.now() + 86_400_000)) }))).toMatchObject({
      ok: false,
      fieldErrors: { order: 'This order could not be found.', received: 'The date and time cannot be in the future.' },
    })
    expect((await listComplaints()).total).toBe(0)
  })

  it('is recorded and acknowledged by anyone in the office, and answered by a manager', async () => {
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    const order = await place([{ id: (await variant('the-oxford-shirt', 'White', 'M')).id }], { method: 'cod' })
    const made = await recordComplaint(neha, input({ order: order.number, email: order.email, acknowledge: 'on' }))
    expect(made).toMatchObject({ ok: true, number: 'GR-0001' })
    const [told] = await sent(order.email, 'complaint-acknowledged')
    expect(told!.body).toContain('Your reference number is GR-0001.')
    expect(told!.body).toContain(words)
    expect(await complaintCounts()).toEqual({ acknowledge: 0, answer: 1 })
    expect((await overviewWork()).complaints).toMatchObject({ total: 1, rows: [{ number: 'GR-0001', orderNumber: order.number }] })
    expect((await listComplaints({ q: order.number })).total).toBe(1)
    // An open complaint keeps the customer's data until it is answered.
    expect(await stillNeeded(db, (await customerPerson(db, { mobile: order.mobile }))!)).toMatch(/GR-0001|SF-/)

    expect(await acknowledgeComplaint(neha, { number: 'GR-0001' })).toMatchObject({ ok: false })
    expect(await addComplaintNote(neha, { number: 'GR-0001', body: 'Photograph received.' })).toMatchObject({ ok: true })
    expect(await writeToCustomer(neha, { about: 'complaint', ref: 'GR-0001', subject: 'A question about GR-0001', body: 'Please tell us the size.' })).toMatchObject({ ok: true })

    const answer = 'We have refunded the shirt in full, because the cuff was torn when it was packed.'
    expect(await answerComplaint(neha, { number: 'GR-0001', answer })).toMatchObject({ ok: false })
    expect(await answerComplaint(arjun, { number: 'GR-0001', answer: 'No.' })).toMatchObject({ ok: false, fieldErrors: { answer: expect.any(String) } })
    expect(await answerComplaint(arjun, { number: 'GR-0001', answer })).toMatchObject({ ok: true })
    expect(await answerComplaint(arjun, { number: 'GR-0001', answer })).toMatchObject({ ok: false, message: 'This complaint has already been answered.' })
    expect((await sent(order.email, 'complaint-answered'))[0]!.body).toContain(answer)
    const detail = (await getComplaint('GR-0001'))!
    expect(detail).toMatchObject({ answer, recordedBy: 'Neha Kulkarni', notes: [{ body: 'Photograph received.' }] })
    expect(detail.history.map((h) => h.action)).toEqual(['complaint.answered', 'complaint.written_to', 'complaint.note_added', 'complaint.acknowledged', 'complaint.recorded'])
    expect(await messagesAbout('GR-0001', [order.email])).toHaveLength(3)
  })

  it('can wait for its acknowledgement and have its details corrected first', async () => {
    const arjun = await actor('manager')
    expect(await recordComplaint(arjun, input({ email: 'wrong@example.in' }))).toMatchObject({ ok: true, number: 'GR-0002' })
    expect(await sent('wrong@example.in', 'complaint-acknowledged')).toHaveLength(0)
    expect(await answerComplaint(arjun, { number: 'GR-0002', answer: 'We have looked into it.' })).toMatchObject({ ok: false, message: expect.stringContaining('acknowledge the complaint first') })
    expect(await updateComplaint(arjun, input({ number: 'GR-0002', email: '', mobile: '98765 43210', channel: 'phone' }))).toMatchObject({ ok: true })
    expect(await acknowledgeComplaint(arjun, { number: 'GR-0002' })).toMatchObject({ ok: true })
    expect((await sent('+919876543210', 'complaint-acknowledged'))[0]!.body).toContain('GR-0002')
    // To answer first, then those answered.
    expect((await listComplaints()).rows.map((c) => c.number)).toEqual(['GR-0002', 'GR-0001'])
    expect((await listComplaints({ state: 'answered' })).rows.map((c) => c.number)).toEqual(['GR-0001'])
  })
})
