/**
 * Complaints to the Grievance Officer (Shop, Complaints): how they reach the shop, their reference
 * numbers and the two dates the Consumer Protection (E-Commerce) Rules give: acknowledged within 48
 * hours, resolved within one month (/legal/grievance). Pure: the office and its tests share it.
 */

import { formatStamp } from './admin-format'
import { inSentence, istDateTimeValue } from './admin-orders'
import { asSeen } from './admin-products'
import { istDay } from './dates'

export const COMPLAINT_CHANNELS = [
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'post', label: 'Post' },
  { value: 'helpline', label: 'National Consumer Helpline' },
] as const
export type ComplaintChannel = (typeof COMPLAINT_CHANNELS)[number]['value']
export const channelLabel = (channel: string) => COMPLAINT_CHANNELS.find((c) => c.value === channel)?.label ?? channel

export const ACKNOWLEDGE_HOURS = 48

/** 7 → "GR-0007" */
export const complaintNumberFor = (n: number) => `GR-${String(n).padStart(4, '0')}`
export const isComplaintNumber = (value: unknown): value is string => typeof value === 'string' && /^GR-\d{4,}$/.test(value)

export const acknowledgeBy = (receivedAt: Date) => new Date(receivedAt.getTime() + ACKNOWLEDGE_HOURS * 3_600_000)

/** The same day and time next month in India; the last day of a shorter month (31 January to 28 February). */
export function answerBy(receivedAt: Date): Date {
  const [day, time] = istDateTimeValue(receivedAt).split('T') as [string, string]
  const [year, month, date] = day.split('-').map(Number) as [number, number, number]
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const due = new Date(Date.UTC(year, month, Math.min(date, lastDay)))
  return new Date(`${due.toISOString().slice(0, 10)}T${time}:00+05:30`)
}

/** The day a customer can still be promised the answer by, or null once it has gone. */
export function answerDue({ receivedAt }: { receivedAt: Date }, now = new Date()): Date | null {
  const by = answerBy(receivedAt)
  return istDay(by) >= istDay(now) ? by : null
}

/** The details the form to correct a complaint is opened with, sent back with it: a change a colleague has saved since is never written over unseen. */
export function complaintSeen(c: { name: string; mobile: string | null; email: string | null; orderNumber: string | null; channel: string; receivedAt: Date; words: string }): string {
  return asSeen(c.name, c.mobile, c.email, c.orderNumber, c.channel, istDateTimeValue(c.receivedAt), c.words)
}

export type ComplaintState = 'acknowledge' | 'answer' | 'answered'
export const COMPLAINT_STATES: Readonly<Record<ComplaintState, string>> = { acknowledge: 'To acknowledge', answer: 'To answer', answered: 'Answered' }

export interface ComplaintDates {
  receivedAt: Date
  acknowledgedAt: Date | null
  answeredAt: Date | null
}

export function complaintState(c: ComplaintDates): ComplaintState {
  return c.answeredAt ? 'answered' : c.acknowledgedAt ? 'answer' : 'acknowledge'
}

/** What is due next and when: "Acknowledge by tomorrow, 10:12 am", or that it is late. Null once answered. */
export function complaintDue(c: ComplaintDates, now: Date): { text: string; late: boolean } | null {
  const state = complaintState(c)
  if (state === 'answered') return null
  const by = state === 'acknowledge' ? acknowledgeBy(c.receivedAt) : answerBy(c.receivedAt)
  const late = by.getTime() < now.getTime()
  return { text: `${state === 'answer' ? 'Answer' : late ? 'Acknowledgement' : 'Acknowledge'} ${late ? 'was due' : 'by'} ${inSentence(formatStamp(by, now))}`, late }
}
