/**
 * Who may do what in the office (ADMIN.md, Roles). Pure data and functions, with no request or
 * database access, so pages, actions, the navigation and unit tests all read the same table.
 *
 * Every Server Action checks its permission on the server (authorizeStaff or requireStaff in
 * ./session); hiding a button is a courtesy, never the check.
 */

import { isInSection } from '@/lib/admin-paths'

export const STAFF_ROLES = ['owner', 'manager', 'assistant'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]

const EVERYONE: readonly StaffRole[] = ['owner', 'manager', 'assistant']
const MANAGERS: readonly StaffRole[] = ['owner', 'manager']
const OWNERS: readonly StaffRole[] = ['owner']

/**
 * The permission table. Names are `area.verb`. What each one covers:
 *
 * - `overview.view`, `orders.view`, `returns.view`, `customers.view`, `stock.view`,
 *   `products.view`, `messages.view`: open the section and read it.
 * - `orders.fulfil`: Mark packed, Ship (shipment, delivery code, first tracking event), Add
 *   tracking event, Mark delivered.
 * - `orders.note`: add an internal note to an order.
 * - `orders.cancel`: cancel an order before it is shipped (restocks; a paid order gets a refund).
 * - `refunds.issue`: record a refund against an order, a return or a payment marked refund due.
 * - `returns.process`: Mark picked up, Mark received (restock or not, with a condition note),
 *   Mark exchanged.
 * - `returns.cancel`: cancel a return (owners and managers: it ends a customer's request).
 * - `products.edit`: a product's words, images, colours and sizes (not its price or status).
 *   Owners and managers: the product page is what customers buy from and carries legal details.
 * - `products.price`: price and sale price.
 * - `products.publish`: draft, active or archived.
 * - `products.create`: add a product.
 * - `stock.adjust`: change a size's stock with a reason (received, correction, damaged…).
 * - `staff.manage`: add staff, change roles, deactivate, reset passwords.
 */
export const PERMISSIONS = {
  'overview.view': EVERYONE,
  'orders.view': EVERYONE,
  'orders.fulfil': EVERYONE,
  'orders.note': EVERYONE,
  'orders.cancel': MANAGERS,
  'refunds.issue': MANAGERS,
  'returns.view': EVERYONE,
  'returns.process': EVERYONE,
  'returns.cancel': MANAGERS,
  'customers.view': EVERYONE,
  'stock.view': EVERYONE,
  'stock.adjust': EVERYONE,
  'products.view': EVERYONE,
  'products.edit': MANAGERS,
  'products.price': MANAGERS,
  'products.publish': MANAGERS,
  'products.create': MANAGERS,
  'messages.view': EVERYONE,
  'staff.manage': OWNERS,
} as const satisfies Record<string, readonly StaffRole[]>

export type Permission = keyof typeof PERMISSIONS

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[]

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (STAFF_ROLES as readonly string[]).includes(value)
}

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && Object.hasOwn(PERMISSIONS, value)
}

/** Whether a role has a permission. Unknown roles and permissions have nothing. */
export function can(role: StaffRole | null | undefined, permission: Permission): boolean {
  if (!role || !isPermission(permission)) return false
  return (PERMISSIONS[permission] as readonly StaffRole[]).includes(role)
}

/** Every permission a role has, in table order. */
export function permissionsFor(role: StaffRole): Permission[] {
  return ALL_PERMISSIONS.filter((permission) => can(role, permission))
}

/** "Owner", "Manager", "Assistant". */
export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  manager: 'Manager',
  assistant: 'Assistant',
}

/** What each role can do, in a sentence, for the staff screen's role choice. */
export const ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  owner: 'Everything, including staff accounts.',
  manager: 'Everything except staff accounts: cancels orders, issues refunds, sets prices and publishes products.',
  assistant: 'Packs and sends orders, receives returns and adjusts stock. Cannot cancel orders, refund, or change products and prices.',
}

/** The office's sections, in navigation order, with the permission that opens each. */
export const ADMIN_SECTIONS = [
  { key: 'overview', label: 'Overview', href: '/admin', permission: 'overview.view' },
  { key: 'orders', label: 'Orders', href: '/admin/orders', permission: 'orders.view' },
  { key: 'returns', label: 'Returns', href: '/admin/returns', permission: 'returns.view' },
  { key: 'products', label: 'Products', href: '/admin/products', permission: 'products.view' },
  { key: 'stock', label: 'Stock', href: '/admin/stock', permission: 'stock.view' },
  { key: 'customers', label: 'Customers', href: '/admin/customers', permission: 'customers.view' },
  { key: 'messages', label: 'Messages', href: '/admin/messages', permission: 'messages.view' },
  { key: 'staff', label: 'Staff', href: '/admin/staff', permission: 'staff.manage' },
] as const satisfies readonly { key: string; label: string; href: string; permission: Permission }[]

export type AdminSection = (typeof ADMIN_SECTIONS)[number]
export type AdminSectionKey = AdminSection['key']

/** The sections a role sees in the navigation. */
export function sectionsFor(role: StaffRole): AdminSection[] {
  return ADMIN_SECTIONS.filter((section) => can(role, section.permission))
}

/**
 * The section an office path belongs to, for `aria-current` ("/admin/orders/TN-0421" → orders).
 * Null outside the sections (the sign-in page, say).
 */
export function sectionForPath(pathname: string): AdminSectionKey | null {
  return ADMIN_SECTIONS.find((s) => isInSection(s.href, pathname))?.key ?? null
}

/**
 * The permission needed to open an office page, for the proxy's redirect before anything renders:
 * the section's view permission ("/admin/staff/…" needs staff.manage), with the pages that only
 * make something new needing the right to make it ("/admin/products/new" needs products.create), and
 * a product's details page the right to edit them ("/admin/products/the-ink-coat/details", products.edit).
 * Null for pages every signed-in staff member may open (sign-in, password, no access). Pages and
 * actions check again for themselves.
 */
export function permissionForPath(pathname: string): Permission | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/admin/products/new') return 'products.create'
  // A product's words are edited on their own page (/admin/products/the-ink-coat/details).
  if (/^\/admin\/products\/[^/]+\/details$/.test(path)) return 'products.edit'
  const section = ADMIN_SECTIONS.find((s) => isInSection(s.href, path))
  return section?.permission ?? null
}
