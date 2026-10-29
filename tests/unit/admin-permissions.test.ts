import { describe, expect, it } from 'vitest'
import {
  ADMIN_SECTIONS,
  ALL_PERMISSIONS,
  PERMISSIONS,
  ROLE_LABELS,
  STAFF_ROLES,
  can,
  isPermission,
  isStaffRole,
  permissionForPath,
  permissionsFor,
  sectionForPath,
  sectionsFor,
  type Permission,
  type StaffRole,
} from '@/server/admin/permissions'

/*
 * Who may do what in the office (ADMIN.md, Roles). Every Server Action and page checks these on
 * the server, so the table itself is checked here, row by row.
 */

const everyone: StaffRole[] = ['owner', 'manager', 'assistant']
const managers: StaffRole[] = ['owner', 'manager']

/** The specification's table, written out by hand so a change to PERMISSIONS must be deliberate. */
const EXPECTED: Record<Permission, StaffRole[]> = {
  // Overview, orders, returns, customers, stock (view)
  'overview.view': everyone,
  'orders.view': everyone,
  'returns.view': everyone,
  'customers.view': everyone,
  'stock.view': everyone,
  'products.view': everyone,
  'messages.view': everyone,
  // Pack, ship, tracking events, mark delivered, receive returns
  'orders.fulfil': everyone,
  'orders.note': everyone,
  'returns.process': everyone,
  // Stock adjustments
  'stock.adjust': everyone,
  // Cancel orders, issue refunds, edit prices and sale prices, publish or archive, create products
  'orders.cancel': managers,
  'refunds.issue': managers,
  'returns.cancel': managers,
  'products.edit': managers,
  'products.price': managers,
  'products.publish': managers,
  'products.create': managers,
  // Staff accounts
  'staff.manage': ['owner'],
}

describe('the permission table', () => {
  it('matches the specification for every role and permission', () => {
    expect(Object.keys(PERMISSIONS).sort()).toEqual(Object.keys(EXPECTED).sort())
    for (const permission of ALL_PERMISSIONS) {
      for (const role of STAFF_ROLES) {
        expect(can(role, permission), `${role} ${permission}`).toBe(EXPECTED[permission].includes(role))
      }
    }
  })

  it('gives an assistant fulfilment and stock, never money, prices, products or staff', () => {
    const assistant = permissionsFor('assistant')
    expect(assistant).toEqual(expect.arrayContaining(['orders.fulfil', 'returns.process', 'stock.adjust', 'orders.note']))
    for (const forbidden of ['orders.cancel', 'refunds.issue', 'products.price', 'products.publish', 'products.create', 'products.edit', 'staff.manage'] as const) {
      expect(assistant).not.toContain(forbidden)
    }
  })

  it('gives a manager everything but staff accounts, and an owner everything', () => {
    expect(permissionsFor('manager')).toEqual(ALL_PERMISSIONS.filter((p) => p !== 'staff.manage'))
    expect(permissionsFor('owner')).toEqual(ALL_PERMISSIONS)
  })

  it('gives nothing to a missing or unknown role, or for an unknown permission', () => {
    expect(can(null, 'orders.view')).toBe(false)
    expect(can(undefined, 'orders.view')).toBe(false)
    expect(can('customer' as StaffRole, 'orders.view')).toBe(false)
    expect(can('owner', 'orders.delete' as Permission)).toBe(false)
    // An inherited property is not a permission.
    expect(can('owner', 'toString' as Permission)).toBe(false)
    expect(isPermission('constructor')).toBe(false)
    expect(isStaffRole('owner')).toBe(true)
    expect(isStaffRole('Owner')).toBe(false)
  })

  it('names each role', () => {
    expect(ROLE_LABELS).toEqual({ owner: 'Owner', manager: 'Manager', assistant: 'Assistant' })
  })
})

describe('the navigation', () => {
  it('lists the sections in order, with Staff for owners only', () => {
    expect(ADMIN_SECTIONS.map((s) => s.label)).toEqual(['Overview', 'Orders', 'Returns', 'Products', 'Stock', 'Customers', 'Messages', 'Staff'])
    expect(sectionsFor('owner').map((s) => s.key)).toContain('staff')
    expect(sectionsFor('manager').map((s) => s.label)).toEqual(['Overview', 'Orders', 'Returns', 'Products', 'Stock', 'Customers', 'Messages'])
    expect(sectionsFor('assistant').map((s) => s.label)).toEqual(sectionsFor('manager').map((s) => s.label))
  })

  it('finds the section of any office page', () => {
    expect(sectionForPath('/admin')).toBe('overview')
    expect(sectionForPath('/admin/orders')).toBe('orders')
    expect(sectionForPath('/admin/orders/TN-0421')).toBe('orders')
    expect(sectionForPath('/admin/staff/')).toBe('staff')
    expect(sectionForPath('/admin/ordersx')).toBeNull()
    expect(sectionForPath('/admin/sign-in')).toBeNull()
  })

  it('knows the permission each page needs before it renders', () => {
    expect(permissionForPath('/admin')).toBe('overview.view')
    expect(permissionForPath('/admin/staff')).toBe('staff.manage')
    expect(permissionForPath('/admin/staff/abc')).toBe('staff.manage')
    expect(permissionForPath('/admin/products')).toBe('products.view')
    expect(permissionForPath('/admin/products/new')).toBe('products.create')
    expect(permissionForPath('/admin/products/new/')).toBe('products.create')
    expect(permissionForPath('/admin/products/the-ink-coat/details')).toBe('products.edit')
    expect(permissionForPath('/admin/products/the-ink-coat')).toBe('products.view')
    expect(permissionForPath('/admin/products/the-ink-coat')).toBe('products.view')
    for (const open of ['/admin/sign-in', '/admin/password', '/admin/no-access']) expect(permissionForPath(open)).toBeNull()
  })
})
