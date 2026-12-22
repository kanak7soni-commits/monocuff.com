import { describe, expect, it } from 'vitest'
import { oneOf, param, sortParam } from '@/lib/admin-query'
import { OVERVIEW_LINKS, dayLabel, ordersPlacedHref, rangeLabel } from '@/lib/admin-overview'
import { auditSubjectHref, roleWithArticle, staffAuditDetail, staffChangeProblem, type StaffSnapshot } from '@/lib/admin-staff'

/* The overview's days in words and its links, and the rules for staff accounts (src/lib/admin-overview.ts, admin-staff.ts). Its figures: sales-figures.test.ts. */

describe('the overview’s days', () => {
  it('are written in words, one or several', () => {
    expect(dayLabel('2026-10-30')).toBe('Friday 30 October')
    expect(rangeLabel('2026-10-24', '2026-10-30')).toBe('24 to 30 October')
    expect(rangeLabel('2026-10-28', '2026-11-03')).toBe('28 October to 3 November')
    expect(rangeLabel('2026-10-30', '2026-10-30')).toBe('30 October')
  })
})

describe('where the overview’s lists lead', () => {
  const query = (href: string) => Object.fromEntries(new URL(href, 'http://shop.test').searchParams)

  it('opens the Orders screen for the days the figures cover', () => {
    expect(ordersPlacedHref('2026-10-30')).toBe('/admin/orders?from=2026-10-30&to=2026-10-30')
    expect(ordersPlacedHref('2026-10-24', '2026-10-30')).toBe('/admin/orders?from=2026-10-24&to=2026-10-30')
  })

  it('uses the parameters each list reads: status, payment, state and its sortable headings', () => {
    const orders = query(OVERVIEW_LINKS.toPack)
    expect(oneOf(orders, 'status', ['confirmed', 'packed'] as const)).toBe('confirmed')
    expect(sortParam(orders, ['placed', 'total'] as const, { key: 'placed', dir: 'desc' })).toEqual({ key: 'placed', dir: 'asc' })
    expect(query(OVERVIEW_LINKS.unpaid).status).toBe('pending_payment')
    expect(query(OVERVIEW_LINKS.refundDue).payment).toBe('refund_due')
    expect(new URL(OVERVIEW_LINKS.toPickUp, 'http://shop.test').pathname).toBe('/admin/returns')
    expect(sortParam(query(OVERVIEW_LINKS.toPickUp), ['requested', 'pickup', 'amount'] as const, { key: 'requested', dir: 'desc' })).toEqual({ key: 'pickup', dir: 'asc' })
    expect(query(OVERVIEW_LINKS.toReceive).status).toBe('to_receive')
    expect(param(query(OVERVIEW_LINKS.lowStock), 'state')).toBe('low')
    expect(sortParam(query(OVERVIEW_LINKS.waiting), ['product', 'stock', 'waiting'] as const, { key: 'product', dir: 'asc' })).toEqual({ key: 'waiting', dir: 'desc' })
  })
})

describe('the rules for staff accounts', () => {
  const priya: StaffSnapshot = { id: 'p', name: 'Priya Nair', role: 'owner', active: true }
  const arjun: StaffSnapshot = { id: 'a', name: 'Arjun Shah', role: 'manager', active: true }
  const ravi: StaffSnapshot = { id: 'r', name: 'Ravi Menon', role: 'owner', active: true }

  it('never lets an owner change their own role, deactivate themselves or reset their own password here', () => {
    expect(staffChangeProblem('p', priya, { kind: 'role', to: 'manager' }, ['p', 'r'])).toBe('You cannot change your own role. Please ask another owner.')
    expect(staffChangeProblem('p', priya, { kind: 'deactivate' }, ['p', 'r'])).toBe('You cannot deactivate your own account. Please ask another owner.')
    expect(staffChangeProblem('p', priya, { kind: 'reset' }, ['p'])).toBe('To change your own password, use Change password.')
  })

  it('never demotes or deactivates the last active owner', () => {
    expect(staffChangeProblem('x', priya, { kind: 'role', to: 'assistant' }, ['p'])).toBe('Priya Nair is the only active owner. Assign another owner first.')
    expect(staffChangeProblem('x', priya, { kind: 'deactivate' }, ['p'])).toBe('Priya Nair is the only active owner. Assign another owner first.')
    // With another active owner, either change is allowed.
    expect(staffChangeProblem('p', ravi, { kind: 'role', to: 'manager' }, ['p', 'r'])).toBeNull()
    expect(staffChangeProblem('p', ravi, { kind: 'deactivate' }, ['p', 'r'])).toBeNull()
  })

  it('allows the ordinary changes, and says when there is nothing to change', () => {
    expect(staffChangeProblem('p', arjun, { kind: 'role', to: 'owner' }, ['p'])).toBeNull()
    expect(staffChangeProblem('p', arjun, { kind: 'role', to: 'manager' }, ['p'])).toBe('Arjun Shah is already a manager.')
    expect(staffChangeProblem('p', arjun, { kind: 'reset' }, ['p'])).toBeNull()
    expect(staffChangeProblem('p', arjun, { kind: 'reactivate' }, ['p'])).toBe('Arjun Shah is already active.')
    const away = { ...arjun, active: false }
    expect(staffChangeProblem('p', away, { kind: 'deactivate' }, ['p'])).toBe('Arjun Shah is already deactivated.')
    expect(staffChangeProblem('p', away, { kind: 'reactivate' }, ['p'])).toBeNull()
    expect(staffChangeProblem('p', away, { kind: 'reset' }, ['p'])).toMatch(/^Arjun Shah is deactivated\. Reactivate the account instead/)
  })

  it('writes staff changes in words for the audit trail, never a password', () => {
    expect(staffAuditDetail('staff.created', { role: 'assistant', email: 'x@y.in' })).toBe('Added as an assistant, with a temporary password.')
    expect(staffAuditDetail('staff.role_changed', { from: 'manager', to: 'owner' })).toBe('From manager to owner.')
    expect(staffAuditDetail('staff.deactivated', { sessionsEnded: 2 })).toBe('Signed out of 2 devices.')
    expect(staffAuditDetail('staff.deactivated', { sessionsEnded: 0 })).toBeNull()
    expect(staffAuditDetail('staff.password_reset', { sessionsEnded: 1 })).toBe('Temporary password issued. Signed out of 1 device.')
    expect(staffAuditDetail('staff.signed_in', {})).toBeNull()
    expect(roleWithArticle('owner')).toBe('an owner')
  })

  it('links an audit entry to its page in the office', () => {
    expect(auditSubjectHref('order', 'SF-0421')).toBe('/admin/orders/SF-0421')
    expect(auditSubjectHref('return', 'RT-0120')).toBe('/admin/returns/RT-0120')
    expect(auditSubjectHref('product', 'the-oxford-shirt')).toBe('/admin/products/the-oxford-shirt')
    expect(auditSubjectHref('variant', '42')).toBe('/admin/stock/42')
    expect(auditSubjectHref('refund', 'x')).toBeNull()
  })
})
