import { describe, expect, it } from 'vitest'
import { DOCUMENTS } from '@/lib/site/documents'
import {
  ADMIN_SECTIONS,
  ALL_PERMISSIONS,
  GROUP_INTROS,
  PERMISSIONS,
  ROLE_LABELS,
  STAFF_ROLES,
  can,
  isPermission,
  isStaffRole,
  permissionForPath,
  permissionsFor,
  sectionForPath,
  settingsReadOnlyLine,
  groupsFor,
  sectionsFor,
  sectionsInGroup,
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
  'messages.send': everyone,
  // The shop's takings: Sales figures, the figures on Overview, what each customer spent
  'figures.view': managers,
  // Pack, ship, tracking events, mark delivered, receive returns
  'orders.fulfil': everyone,
  'orders.note': everyone,
  'returns.process': everyone,
  // Stock adjustments
  'stock.adjust': everyone,
  // Cancel orders, issue refunds, edit prices and sale prices, publish or archive, create products
  // Take an order, correct one, change a size, record a payment made another way or the courier's
  'orders.edit': managers,
  'orders.cancel': managers,
  // Download orders, returns and a month's GST
  'orders.export': managers,
  'refunds.issue': managers,
  'returns.cancel': managers,
  // Discount codes and offers (STITCHFORD.md §6): everyone sees them, managers and owners change them
  'discounts.view': everyone,
  'discounts.edit': managers,
  'products.edit': managers,
  'products.price': managers,
  'products.publish': managers,
  'products.create': managers,
  // Customers' reviews (STITCHFORD.md §7): everyone reads them, managers and owners publish them
  'reviews.view': everyone,
  'reviews.moderate': managers,
  // Staff accounts
  'staff.manage': ['owner'],
  // The site (CONTENT.md, Permissions): every Site and Settings screen can be seen by everyone
  'content.view': everyone,
  // Home pages, collection words, written pages, journal, menus and footer, announcement, categories, fabrics, size charts, photographs
  'content.edit': managers,
  // Shop status; Policies: the money rules (fees, free delivery, express, payment limits), the return window and the service promises (STITCHFORD.md §5); Delivery: holidays, delivery times, PIN codes, couriers
  'settings.policies': managers,
  // Store details, contact and legal, appearance, office notices; restoring their versions
  'settings.edit': ['owner'],
  // Newsletter subscribers: see, export, remove
  'newsletter.manage': managers,
  // Customers: their details, cash on delivery, consents, downloads and erasing their data
  'customers.edit': managers,
  // Complaints: everyone records them, managers and owners answer them
  'complaints.view': everyone,
  'complaints.record': everyone,
  'complaints.answer': managers,
  // Everyone's changes in the office
  'history.view': ['owner'],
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

  it('gives an assistant fulfilment and stock, never money, takings, prices, products or staff', () => {
    const assistant = permissionsFor('assistant')
    expect(assistant).toEqual(expect.arrayContaining(['orders.fulfil', 'returns.process', 'stock.adjust', 'orders.note']))
    for (const forbidden of ['figures.view', 'orders.cancel', 'refunds.issue', 'products.price', 'products.publish', 'products.create', 'products.edit', 'discounts.edit', 'staff.manage'] as const) {
      expect(assistant).not.toContain(forbidden)
    }
  })

  it('gives a manager everything but staff accounts and the store’s settings other than its policies, and an owner everything', () => {
    expect(permissionsFor('manager')).toEqual(ALL_PERMISSIONS.filter((p) => p !== 'staff.manage' && p !== 'settings.edit' && p !== 'history.view'))
    expect(permissionsFor('manager')).toContain('settings.policies')
    expect(permissionsFor('assistant')).not.toContain('settings.policies')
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

  it('tells the Settings overview who changes its screens, as the table has it', () => {
    // The overview once said only owners could change settings after managers were given Policies.
    const intro = GROUP_INTROS.settings!
    expect(can('manager', 'settings.policies')).toBe(true)
    expect(can('manager', 'settings.edit')).toBe(false)
    expect(intro).toMatch(/Owners can change all settings/)
    expect(intro).toMatch(/managers can change Shop status, Policies and Delivery/)
    const managersChange = sectionsInGroup('settings').filter(({ href }) => Object.values(DOCUMENTS).some((document) => document.officeHref === href && can('manager', document.edit)))
    expect(managersChange.map((section) => section.label)).toEqual(['Shop status', 'Policies', 'Delivery'])
    expect(intro).not.toMatch(/Only owners/)
    expect(PERMISSIONS['content.view']).toEqual(everyone)
    expect(intro).toMatch(/all staff can view them/)
  })

  it('tells an assistant on Policies and Delivery, and a manager on the other settings, who can change them', () => {
    // Assistants see the money rules but only managers and owners change them (STITCHFORD.md §5).
    expect(can('assistant', 'settings.policies')).toBe(false)
    expect(settingsReadOnlyLine('settings.policies')).toBe('You can view these settings. Only managers and owners can change them.')
    expect(settingsReadOnlyLine('settings.edit')).toBe('You can view these settings. Only owners can change them.')
  })

  it('names each role', () => {
    expect(ROLE_LABELS).toEqual({ owner: 'Owner', manager: 'Manager', assistant: 'Assistant' })
  })
})

describe('the navigation', () => {
  it('lists the sections in order, in their groups, with Staff for owners only, and Sales figures and Newsletter for managers and owners', () => {
    const shape = (role: StaffRole) => groupsFor(role).map((g) => `${g.label}: ${g.sections.map((s) => s.label).join(', ')}`)
    expect(shape('owner')).toEqual([
      'Shop: Overview, Orders, Returns, Customers, Complaints, Discounts, Sales figures, Newsletter, Messages',
      'Catalogue: Products, Stock, Reviews, Categories, Fabrics, Size guide',
      'Site: Home page, Collections, Fabrics page, Pages, Journal, Menus and footer, Announcement, Standard wording, Photographs, Old addresses',
      'Settings: Shop status, Store details, Contact and legal, Policies, Delivery, Appearance, Office notices, Staff, History',
    ])
    expect(ADMIN_SECTIONS.map((s) => s.label)).toEqual(groupsFor('owner').flatMap((g) => g.sections.map((s) => s.label)))
    expect(sectionsFor('manager').map((s) => s.key)).not.toContain('staff')
    expect(sectionsFor('manager').map((s) => s.key)).toContain('newsletter')
    expect(sectionsFor('manager').map((s) => s.key)).toContain('sales')
    expect(sectionsFor('assistant').map((s) => s.key)).not.toContain('newsletter')
    expect(sectionsFor('assistant').map((s) => s.key)).not.toContain('sales')
    expect(sectionsFor('assistant').map((s) => s.key)).toContain('settings-policies')
    // The shop's existing sections keep their addresses.
    for (const [key, href] of Object.entries({ overview: '/admin', orders: '/admin/orders', returns: '/admin/returns', products: '/admin/products', stock: '/admin/stock', customers: '/admin/customers', messages: '/admin/messages', staff: '/admin/staff' })) {
      expect(ADMIN_SECTIONS.find((s) => s.key === key)?.href).toBe(href)
    }
  })

  it('finds the section of any office page', () => {
    expect(sectionForPath('/admin')).toBe('overview')
    expect(sectionForPath('/admin/orders')).toBe('orders')
    expect(sectionForPath('/admin/orders/SF-0421')).toBe('orders')
    expect(sectionForPath('/admin/staff/')).toBe('staff')
    expect(sectionForPath('/admin/ordersx')).toBeNull()
    expect(sectionForPath('/admin/sign-in')).toBeNull()
  })

  it('knows the permission each page needs before it renders', () => {
    expect(permissionForPath('/admin')).toBe('overview.view')
    expect(permissionForPath('/admin/sales')).toBe('figures.view')
    expect(permissionForPath('/admin/sales/export')).toBe('figures.view')
    expect(permissionForPath('/admin/staff')).toBe('staff.manage')
    expect(permissionForPath('/admin/staff/abc')).toBe('staff.manage')
    expect(permissionForPath('/admin/products')).toBe('products.view')
    expect(permissionForPath('/admin/products/new')).toBe('products.create')
    expect(permissionForPath('/admin/products/new/')).toBe('products.create')
    expect(permissionForPath('/admin/products/the-oxford-shirt/details')).toBe('products.edit')
    expect(permissionForPath('/admin/products/the-oxford-shirt')).toBe('products.view')
    expect(permissionForPath('/admin/products/the-oxford-shirt')).toBe('products.view')
    for (const open of ['/admin/sign-in', '/admin/password', '/admin/no-access']) expect(permissionForPath(open)).toBeNull()
    expect(permissionForPath('/admin/site/announcement')).toBe('content.view')
    expect(permissionForPath('/admin/site/photographs/12')).toBe('content.view')
    expect(permissionForPath('/admin/site')).toBe('content.view')
    expect(permissionForPath('/admin/settings/policies')).toBe('content.view')
    expect(permissionForPath('/admin/settings')).toBe('content.view')
    expect(permissionForPath('/admin/categories')).toBe('content.view')
    expect(permissionForPath('/admin/settings/notices')).toBe('content.view')
    expect(permissionForPath('/admin/history')).toBe('history.view')
    expect(permissionForPath('/admin/complaints/GR-0001')).toBe('complaints.view')
    expect(permissionForPath('/admin/newsletter')).toBe('newsletter.manage')
    expect(permissionForPath('/admin/preview/pages/3')).toBe('content.view')
    expect(sectionForPath('/admin/site/photographs/12')).toBe('site-photographs')
  })
})
