import { execSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { actor, place, sent, variant } from './office-orders'
import { istDateTimeValue } from '@/lib/admin-orders'
import { answerBy, complaintSeen } from '@/lib/complaints'
import { formatFullDate, istDay } from '@/lib/dates'
import { NO_LINKS, NO_LINKS_IN_MESSAGES } from '@/lib/written-links'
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
    // A link written as on a page would be read with its brackets; a whole address opens from the email.
    expect(await answerComplaint(arjun, { number: 'GR-0001', answer: `${answer} See [returns](/help/returns).` })).toMatchObject({ ok: false, fieldErrors: { answer: NO_LINKS_IN_MESSAGES } })
    const written = { about: 'complaint', ref: 'GR-0001', subject: 'See [our size guide](/help/size-guide)', body: 'Please choose your size with [our size guide](/help/size-guide).' }
    expect(await writeToCustomer(neha, written)).toMatchObject({ ok: false, fieldErrors: { subject: NO_LINKS, body: NO_LINKS_IN_MESSAGES } })
    expect(await messagesAbout('GR-0001', [order.email])).toHaveLength(2)
    expect(await answerComplaint(arjun, { number: 'GR-0001', answer })).toEqual({ ok: true, message: 'Answer sent to the customer.' })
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

  it('is acknowledged again at a corrected address, and never written over by a form opened before a colleague changed it', async () => {
    const neha = await actor('assistant')
    const arjun = await actor('manager')
    expect(await recordComplaint(neha, input({ email: 'mira@example.in', acknowledge: 'on' }))).toMatchObject({ ok: true, number: 'GR-0003' })
    const opened = (await getComplaint('GR-0003'))!
    const form = (extra: object = {}) => input({ number: 'GR-0003', email: 'mira@example.in', received: istDateTimeValue(opened.receivedAt), seen: complaintSeen(opened), ...extra })

    // The customer's name: they have the reference number where the messages go.
    expect(await updateComplaint(arjun, form({ name: 'Mira Iyer' }))).toEqual({ ok: true, message: 'Changes saved.' })
    expect(await sent('mira@example.in', 'complaint-acknowledged')).toHaveLength(1)

    // A form opened before that would put the old name back.
    expect(await updateComplaint(neha, form({ email: 'meera.iyer@example.in' }))).toEqual({
      ok: false,
      conflict: true,
      message: expect.stringMatching(/^Arjun Shah changed this complaint .+\. Open the latest version to see their changes\.$/),
    })
    const corrected = (await getComplaint('GR-0003'))!
    expect(corrected).toMatchObject({ name: 'Mira Iyer', email: 'mira@example.in' })

    expect(await updateComplaint(neha, form({ name: 'Mira Iyer', email: 'meera.iyer@example.in', seen: complaintSeen(corrected) }))).toEqual({
      ok: true,
      message: 'Changes saved. A message is queued for the customer, with the reference number and the date of the answer.',
    })
    expect((await sent('meera.iyer@example.in', 'complaint-acknowledged'))[0]!.body).toContain('Your reference number is GR-0003.')
    const after = (await getComplaint('GR-0003'))!
    // The 48 hours were kept by the first; the second is an entry of its own.
    expect(after.acknowledgedAt).toEqual(corrected.acknowledgedAt)
    expect(after.history.map((h) => h.action)).toEqual(['complaint.acknowledged_again', 'complaint.updated', 'complaint.updated', 'complaint.acknowledged', 'complaint.recorded'])
    // A mobile number beside the address changes nothing about where the messages go.
    expect(await updateComplaint(neha, form({ name: 'Mira Iyer', email: 'meera.iyer@example.in', mobile: '98765 43211', seen: complaintSeen(after) }))).toEqual({ ok: true, message: 'Changes saved.' })
  })

  it('tells the customer again when the day of the answer moves with the time the complaint was received', async () => {
    const neha = await actor('assistant')
    const email = 'kabir@example.in'
    expect(await recordComplaint(neha, input({ email, acknowledge: 'on' }))).toMatchObject({ ok: true, number: 'GR-0004' })
    const { receivedAt } = (await getComplaint('GR-0004'))!
    const correct = async (at: Date) => updateComplaint(neha, input({ number: 'GR-0004', email, received: istDateTimeValue(at), seen: complaintSeen((await getComplaint('GR-0004'))!) }))
    const told = async (at: Date) => (await sent(email, 'complaint-acknowledged')).filter((message) => message.body.includes(formatFullDate(answerBy(at)))).length

    // Four days, so that the end of a short month never gives both the same day.
    const earlier = new Date(receivedAt.getTime() - 4 * 86_400_000)
    expect(await correct(earlier)).toEqual({ ok: true, message: 'Changes saved. A message is queued for the customer, with the reference number and the date of the answer.' })
    expect([await told(receivedAt), await told(earlier)]).toEqual([1, 1])
    // Another minute of the same day: the date the customer has is right.
    const minute = [60_000, -60_000].map((by) => new Date(earlier.getTime() + by)).find((at) => istDay(at) === istDay(earlier))!
    expect(await correct(minute)).toEqual({ ok: true, message: 'Changes saved.' })
    expect(await sent(email, 'complaint-acknowledged')).toHaveLength(2)
  })

  it('promises no day for the answer once that day has gone', async () => {
    const neha = await actor('assistant')
    const email = 'late@example.in'
    const long = istDateTimeValue(new Date(Date.now() - 45 * 86_400_000))
    expect(await recordComplaint(neha, input({ email, received: long, acknowledge: 'on' }))).toMatchObject({ ok: true, number: 'GR-0005' })
    const [told] = await sent(email, 'complaint-acknowledged')
    expect(told!.body).toContain('We have received your complaint to Stitchford. Your reference number is GR-0005. To check its status, please contact us and quote this number.')
    expect(told!.body).not.toContain('We will answer it by')
    // Received earlier still: the customer knows all there is to tell.
    const seen = async () => complaintSeen((await getComplaint('GR-0005'))!)
    const earlier = istDateTimeValue(new Date(Date.now() - 50 * 86_400_000))
    expect(await updateComplaint(neha, input({ number: 'GR-0005', email, received: earlier, seen: await seen() }))).toEqual({ ok: true, message: 'Changes saved.' })
    // In truth received an hour ago: now there is a day to promise.
    expect(await updateComplaint(neha, input({ number: 'GR-0005', email, seen: await seen() }))).toEqual({
      ok: true,
      message: 'Changes saved. A message is queued for the customer, with the reference number and the date of the answer.',
    })
    expect(await sent(email, 'complaint-acknowledged')).toHaveLength(2)
    // Recorded first and acknowledged later: staff read what the customer is told.
    expect(await recordComplaint(neha, input({ email, received: long }))).toMatchObject({ ok: true, number: 'GR-0006' })
    expect(await acknowledgeComplaint(neha, { number: 'GR-0006' })).toEqual({ ok: true, message: 'Complaint acknowledged. A message is queued for the customer, with the reference number.' })
  })
})
