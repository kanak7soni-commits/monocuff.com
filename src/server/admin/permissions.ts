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
 * - `messages.send`: send a message to a customer again, send a test email to oneself, and try the
 *   waiting messages now. Everyone: whoever answers the customer can send the message they are missing.
 * - `orders.fulfil`: Mark packed, Ship (shipment, delivery code, first tracking event), Add
 *   tracking event, Mark delivered.
 * - `orders.note`: add an internal note to an order.
 * - `orders.cancel`: cancel an order before it is shipped (restocks; a paid order gets a refund).
 * - `refunds.issue`: record a refund against an order, a return or a payment marked refund due.
 * - `returns.process`: Mark picked up, Mark received (restock or not, with a condition note),
 *   Mark exchanged.
 * - `returns.cancel`: cancel a return (owners and managers: it ends a customer's request).
 * - `discounts.view`: open Discounts and see each code and offer, its uses and its orders.
 * - `discounts.edit`: add, change, pause and remove discount codes and offers (owners and managers:
 *   they change what customers pay, as prices do).
 * - `reviews.view`: open Reviews and read what customers wrote.
 * - `reviews.moderate`: publish a review, or say why it is not published (owners and managers).
 *   Nobody can change a customer's words.
 * - `products.edit`: a product's words, images, colours and sizes (not its price or status).
 *   Owners and managers: the product page is what customers buy from and carries legal details.
 * - `products.price`: price and sale price.
 * - `products.publish`: draft, active or archived.
 * - `products.create`: add a product, duplicate one, or delete one never published or ordered.
 * - `stock.adjust`: change a size's stock with a reason (received, correction, damaged…).
 * - `staff.manage`: add staff, change roles, deactivate, reset passwords.
 * - `content.view`: open every Site and Settings screen, and Categories, Fabrics and Size guide
 *   (read only without the permissions below).
 * - `content.edit`: edit and publish the home pages, collection words, written pages, journal,
 *   menus and footer, announcement, categories, fabrics and size charts; upload photographs to
 *   the library and change or remove them; restore a version of any of these.
 * - `settings.policies`: the Shop status screen, and the Policies screen: the money rules (delivery and cash on delivery fees,
 *   free delivery, express, the payment limits), the return window and the service promises;
 *   restore a version of it (owners and managers: STITCHFORD.md §5).
 * - `settings.edit`: store details, contact and legal details, delivery and appearance; restore a
 *   version of these.
 * - `newsletter.manage`: see, export and remove newsletter subscribers.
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
  'discounts.view': EVERYONE,
  'discounts.edit': MANAGERS,
  'stock.view': EVERYONE,
  'stock.adjust': EVERYONE,
  'products.view': EVERYONE,
  'products.edit': MANAGERS,
  'products.price': MANAGERS,
  'products.publish': MANAGERS,
  'products.create': MANAGERS,
  'reviews.view': EVERYONE,
  'reviews.moderate': MANAGERS,
  'messages.view': EVERYONE,
  'messages.send': EVERYONE,
  'staff.manage': OWNERS,
  'content.view': EVERYONE,
  'content.edit': MANAGERS,
  'settings.policies': MANAGERS,
  'settings.edit': OWNERS,
  'newsletter.manage': MANAGERS,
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

/** Who has a permission, for a sentence, from the table: "owners", "managers and owners". */
export function whoMay(permission: Permission): string {
  const roles: readonly StaffRole[] = PERMISSIONS[permission]
  return roles.includes('assistant') ? 'everyone in the office' : roles.includes('manager') ? 'managers and owners' : 'owners'
}

/**
 * The line on a Settings screen for someone who may look but not change it: an assistant on
 * Policies (the money rules, STITCHFORD.md §5), a manager or assistant on the others.
 */
export function settingsReadOnlyLine(permission: Permission): string {
  return `You can view these settings. Only ${whoMay(permission)} can change them.`
}

/** "Owner", "Manager", "Assistant". */
export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  manager: 'Manager',
  assistant: 'Assistant',
}

/** What each role can do, in a sentence, for the staff screen's role choice. */
export const ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  owner: 'Full access, including staff accounts and all settings.',
  manager: 'Cancels orders, issues refunds, manages products, prices and discounts, publishes customer reviews, and edits site content, policies and fees. Cannot manage staff accounts or change other settings.',
  assistant: 'Packs and dispatches orders, processes returns and adjusts stock. Can view site content and settings but not change them. Cannot cancel orders, issue refunds, or change products, prices and discounts.',
}

/**
 * The groups of the office's navigation, in order. `href` is where the group's name leads on
 * phones and tablets (which show one group's sections at a time): its first section, or the
 * overview of its screens for Site and Settings. Every role can open each of these.
 */
export const ADMIN_GROUPS = [
  { key: 'shop', label: 'Shop', href: '/admin' },
  { key: 'catalogue', label: 'Catalogue', href: '/admin/products' },
  { key: 'site', label: 'Site', href: '/admin/site' },
  { key: 'settings', label: 'Settings', href: '/admin/settings' },
] as const

export type AdminGroupKey = (typeof ADMIN_GROUPS)[number]['key']

/**
 * The line under the Site and Settings overviews' titles. Settings says who changes its screens,
 * so it follows the table above: owners change every screen (`settings.edit`), managers the
 * Shop status and Policies screens too (`settings.policies`), and everyone can open them (`content.view`). A unit
 * test holds the sentence to the table.
 */
export const GROUP_INTROS: Partial<Record<AdminGroupKey, string>> = {
  site: 'The shop’s content: home page, collections, pages, journal, menus and photographs.',
  settings:
    'Store details and policies used across the shop. Owners can change all settings, managers can change Shop status and Policies, and all staff can view them.',
}

/**
 * The office's sections, in navigation order, by group, with the permission that opens each.
 * `description` says in one line what the screen changes on the shop (the Site and Settings
 * overviews list it); `shopHref` is where to see it there.
 */
export const ADMIN_SECTIONS = [
  { key: 'overview', group: 'shop', label: 'Overview', href: '/admin', permission: 'overview.view' },
  { key: 'orders', group: 'shop', label: 'Orders', href: '/admin/orders', permission: 'orders.view' },
  { key: 'returns', group: 'shop', label: 'Returns', href: '/admin/returns', permission: 'returns.view' },
  { key: 'customers', group: 'shop', label: 'Customers', href: '/admin/customers', permission: 'customers.view' },
  { key: 'discounts', group: 'shop', label: 'Discounts', href: '/admin/discounts', permission: 'discounts.view', description: 'Discount codes, and offers that apply automatically.' },
  { key: 'newsletter', group: 'shop', label: 'Newsletter', href: '/admin/newsletter', permission: 'newsletter.manage', description: 'Subscribers from the footer, checkout and customer accounts.' },
  { key: 'messages', group: 'shop', label: 'Messages', href: '/admin/messages', permission: 'messages.view' },
  { key: 'products', group: 'catalogue', label: 'Products', href: '/admin/products', permission: 'products.view' },
  { key: 'stock', group: 'catalogue', label: 'Stock', href: '/admin/stock', permission: 'stock.view' },
  { key: 'reviews', group: 'catalogue', label: 'Reviews', href: '/admin/reviews', permission: 'reviews.view', description: 'Reviews by customers who bought a product, published once they have been checked.' },
  { key: 'categories', group: 'catalogue', label: 'Categories', href: '/admin/categories', permission: 'content.view', description: 'Product categories: names, order and visibility.', shopHref: '/' },
  { key: 'fabrics', group: 'catalogue', label: 'Fabrics', href: '/admin/fabrics', permission: 'content.view', description: 'Fabric pages, and the fabrics in menus, search and Shop by fabric.', shopHref: '/fabrics' },
  { key: 'size-guide', group: 'catalogue', label: 'Size guide', href: '/admin/size-guide', permission: 'content.view', description: 'Size charts on the size guide page and product pages.', shopHref: '/help/size-guide' },
  { key: 'site-home', group: 'site', label: 'Home page', href: '/admin/site/home', permission: 'content.view', description: 'Everything on the home page: the main photograph, the headline, the sections and their order.', shopHref: '/' },
  { key: 'site-collections', group: 'site', label: 'Collections', href: '/admin/site/collections', permission: 'content.view', description: 'Collection introductions, Shop the look and the message for empty collections.', shopHref: '/men/oxford-shirts' },
  { key: 'site-pages', group: 'site', label: 'Pages', href: '/admin/site/pages', permission: 'content.view', description: 'Help, legal and About pages, such as Delivery, Returns and Terms of sale.', shopHref: '/help/delivery' },
  { key: 'site-journal', group: 'site', label: 'Journal', href: '/admin/site/journal', permission: 'content.view', description: 'Journal stories and the journal page.', shopHref: '/journal' },
  { key: 'site-menus', group: 'site', label: 'Menus and footer', href: '/admin/site/menus', permission: 'content.view', description: 'The main menu, phone menu, popular searches, social media pages and footer.', shopHref: '/' },
  { key: 'site-announcement', group: 'site', label: 'Announcement', href: '/admin/site/announcement', permission: 'content.view', description: 'The announcement bar at the top of every page.', shopHref: '/' },
  { key: 'site-photographs', group: 'site', label: 'Photographs', href: '/admin/site/photographs', permission: 'content.view', description: 'Photographs for the home page, collections, pages and journal.' },
  { key: 'settings-status', group: 'settings', label: 'Shop status', href: '/admin/settings/status', permission: 'content.view', description: 'Whether the shop is open, not taking orders or closed, and the message customers see.', shopHref: '/' },
  { key: 'settings-store', group: 'settings', label: 'Store details', href: '/admin/settings/store', permission: 'content.view', description: 'Store name, logo, icon, season, and what search results and shared links show.', shopHref: '/' },
  { key: 'settings-contact', group: 'settings', label: 'Contact and legal', href: '/admin/settings/contact', permission: 'content.view', description: 'Telephone, WhatsApp, email, opening hours, company details and the Grievance Officer.', shopHref: '/help/contact' },
  { key: 'settings-policies', group: 'settings', label: 'Policies', href: '/admin/settings/policies', permission: 'content.view', description: 'Return window, delivery fees, payment methods, cash on delivery, order limits, stock messages, checkout and reply times.', shopHref: '/help/returns' },
  { key: 'settings-delivery', group: 'settings', label: 'Delivery', href: '/admin/settings/delivery', permission: 'content.view', description: 'Working days and holidays, delivery times and areas, PIN codes, couriers and the delivery code.', shopHref: '/help/delivery' },
  { key: 'settings-appearance', group: 'settings', label: 'Appearance', href: '/admin/settings/appearance', permission: 'content.view', description: 'Shop colours, heading font and wordmark letter spacing.', shopHref: '/' },
  { key: 'staff', group: 'settings', label: 'Staff', href: '/admin/staff', permission: 'staff.manage', description: 'Staff accounts, roles and permissions.' },
] as const satisfies readonly { key: string; group: AdminGroupKey; label: string; href: string; permission: Permission; description?: string; shopHref?: string }[]

export type AdminSection = (typeof ADMIN_SECTIONS)[number]
export type AdminSectionKey = AdminSection['key']

/** The sections a role sees in the navigation. */
export function sectionsFor(role: StaffRole): AdminSection[] {
  return ADMIN_SECTIONS.filter((section) => can(role, section.permission))
}

/** The navigation's groups for a role, each with the sections it includes (groups left empty are left out). */
export function groupsFor(role: StaffRole): { key: AdminGroupKey; label: string; href: string; sections: AdminSection[] }[] {
  const sections = sectionsFor(role)
  return ADMIN_GROUPS.map((group) => ({ ...group, sections: sections.filter((s) => s.group === group.key) })).filter((g) => g.sections.length > 0)
}

/** The sections of one group ("site", "settings"), for the group's own page. */
export function sectionsInGroup(group: AdminGroupKey): AdminSection[] {
  return ADMIN_SECTIONS.filter((section) => section.group === group)
}

/**
 * The section an office path belongs to, for `aria-current` ("/admin/orders/SF-0421" → orders).
 * Null outside the sections (the sign-in page, say).
 */
export function sectionForPath(pathname: string): AdminSectionKey | null {
  return ADMIN_SECTIONS.find((s) => isInSection(s.href, pathname))?.key ?? null
}

/**
 * The permission needed to open an office page, for the proxy's redirect before anything renders:
 * the section's view permission ("/admin/staff/…" needs staff.manage), with the pages that only
 * make something new needing the right to make it ("/admin/products/new" needs products.create, "/admin/discounts/new"
 * discounts.edit), and
 * a product's details page the right to edit them ("/admin/products/the-oxford-shirt/details", products.edit).
 * Null for pages every signed-in staff member may open (sign-in, password, no access). Pages and
 * actions check again for themselves.
 */
export function permissionForPath(pathname: string): Permission | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/admin/products/new') return 'products.create'
  if (path === '/admin/discounts/new') return 'discounts.edit'
  // The Site and Settings overviews, and staff-only previews of drafts (/admin/preview/…).
  if (path === '/admin/site' || path === '/admin/settings' || path === '/admin/preview' || path.startsWith('/admin/preview/')) return 'content.view'
  // A product's words are edited on their own page (/admin/products/the-oxford-shirt/details).
  if (/^\/admin\/products\/[^/]+\/details$/.test(path)) return 'products.edit'
  const section = ADMIN_SECTIONS.find((s) => isInSection(s.href, path))
  return section?.permission ?? null
}
