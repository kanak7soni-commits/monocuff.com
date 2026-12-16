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
 * - `content.view`: open every Site and Settings screen, and Categories, Fabrics and Size guide
 *   (read only without the permissions below).
 * - `content.edit`: edit and publish the home pages, collection words, written pages, journal,
 *   menus and footer, announcement, categories, fabrics and size charts; upload photographs to
 *   the library and change or remove them; restore a version of any of these.
 * - `settings.policies`: the Policies screen: the money rules (delivery and cash on delivery fees,
 *   free delivery, express, the payment limits), the return window and the service promises;
 *   restore a version of it (owners and managers: MONOCUFF.md §5).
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
  'stock.view': EVERYONE,
  'stock.adjust': EVERYONE,
  'products.view': EVERYONE,
  'products.edit': MANAGERS,
  'products.price': MANAGERS,
  'products.publish': MANAGERS,
  'products.create': MANAGERS,
  'messages.view': EVERYONE,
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
 * Policies (the money rules, MONOCUFF.md §5), a manager or assistant on the others.
 */
export function settingsReadOnlyLine(permission: Permission): string {
  return `You can see these settings but not change them. Only ${whoMay(permission)} can.`
}

/** "Owner", "Manager", "Assistant". */
export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  manager: 'Manager',
  assistant: 'Assistant',
}

/** What each role can do, in a sentence, for the staff screen's role choice. */
export const ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  owner: 'Everything, including staff accounts and the store’s settings: details, contact and legal, policies, delivery and appearance.',
  manager: 'Everything except staff accounts and the store’s settings other than its policies: cancels orders, issues refunds, sets prices and fees, publishes products and edits the site’s pages.',
  assistant: 'Packs and sends orders, receives returns and adjusts stock. Can see the site’s pages and settings but not change them. Cannot cancel orders, refund, or change products and prices.',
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
 * Policies screen too (`settings.policies`), and everyone can open them (`content.view`). A unit
 * test holds the sentence to the table.
 */
export const GROUP_INTROS: Partial<Record<AdminGroupKey, string>> = {
  site: 'What customers read and see on the shop besides the products. Each screen says what it changes and links to the page on the shop.',
  settings:
    'The store’s details and promises, which the shop’s pages state wherever they come up. Owners can change them all, managers can change Policies (the money rules and promises), and everyone can see them.',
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
  { key: 'newsletter', group: 'shop', label: 'Newsletter', href: '/admin/newsletter', permission: 'newsletter.manage', description: 'Who receives the newsletter, signed up in the footer, at checkout or in their account.' },
  { key: 'messages', group: 'shop', label: 'Messages', href: '/admin/messages', permission: 'messages.view' },
  { key: 'products', group: 'catalogue', label: 'Products', href: '/admin/products', permission: 'products.view' },
  { key: 'stock', group: 'catalogue', label: 'Stock', href: '/admin/stock', permission: 'stock.view' },
  { key: 'categories', group: 'catalogue', label: 'Categories', href: '/admin/categories', permission: 'content.view', description: 'The shirt types the shop’s collections are filed under: their names, order, and whether each is on the shop.', shopHref: '/' },
  { key: 'fabrics', group: 'catalogue', label: 'Fabrics', href: '/admin/fabrics', permission: 'content.view', description: 'The fabric pages, the fabrics in the menus and search, and Shop by fabric.', shopHref: '/fabrics' },
  { key: 'size-guide', group: 'catalogue', label: 'Size guide', href: '/admin/size-guide', permission: 'content.view', description: 'The size charts on the size guide page and in the size guide on product pages.', shopHref: '/help/size-guide' },
  { key: 'site-home', group: 'site', label: 'Home pages', href: '/admin/site/home', permission: 'content.view', description: 'The home page: photograph, headline, look, gifts and the bands below.', shopHref: '/' },
  { key: 'site-collections', group: 'site', label: 'Collections', href: '/admin/site/collections', permission: 'content.view', description: 'The words beside each collection’s heading, the shop-the-look rows and the fittings tile.', shopHref: '/men/oxford-shirts' },
  { key: 'site-pages', group: 'site', label: 'Pages', href: '/admin/site/pages', permission: 'content.view', description: 'The help, legal and house pages, such as Delivery, Returns, Terms of sale and About.', shopHref: '/help/delivery' },
  { key: 'site-journal', group: 'site', label: 'Journal', href: '/admin/site/journal', permission: 'content.view', description: 'The journal’s stories and its page.', shopHref: '/journal' },
  { key: 'site-menus', group: 'site', label: 'Menus and footer', href: '/admin/site/menus', permission: 'content.view', description: 'The menu, the phone menu, popular searches and the footer.', shopHref: '/' },
  { key: 'site-announcement', group: 'site', label: 'Announcement', href: '/admin/site/announcement', permission: 'content.view', description: 'The line above the header on every page of the shop.', shopHref: '/' },
  { key: 'site-photographs', group: 'site', label: 'Photographs', href: '/admin/site/photographs', permission: 'content.view', description: 'The photographs the home pages, collections, pages and journal can use.' },
  { key: 'settings-store', group: 'settings', label: 'Store details', href: '/admin/settings/store', permission: 'content.view', description: 'The store’s name and wordmark, the season, and the description search engines show.', shopHref: '/' },
  { key: 'settings-contact', group: 'settings', label: 'Contact and legal', href: '/admin/settings/contact', permission: 'content.view', description: 'Telephone, email, opening hours, the atelier’s address, the company’s legal details and the Grievance Officer.', shopHref: '/help/contact' },
  { key: 'settings-policies', group: 'settings', label: 'Policies', href: '/admin/settings/policies', permission: 'content.view', description: 'Return and alteration windows, delivery and cash on delivery fees, free delivery, express, payment limits and the service promises.', shopHref: '/help/returns' },
  { key: 'settings-delivery', group: 'settings', label: 'Delivery', href: '/admin/settings/delivery', permission: 'content.view', description: 'Where express delivery goes, standard delivery times, remote areas and the courier.', shopHref: '/help/delivery' },
  { key: 'settings-appearance', group: 'settings', label: 'Appearance', href: '/admin/settings/appearance', permission: 'content.view', description: 'The shop’s colours, its house typeface and the wordmark’s letter spacing.', shopHref: '/' },
  { key: 'staff', group: 'settings', label: 'Staff', href: '/admin/staff', permission: 'staff.manage', description: 'Who can sign in to the office, and what each person’s role lets them do.' },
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
 * The section an office path belongs to, for `aria-current` ("/admin/orders/MC-0421" → orders).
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
  // The Site and Settings overviews, and staff-only previews of drafts (/admin/preview/…).
  if (path === '/admin/site' || path === '/admin/settings' || path === '/admin/preview' || path.startsWith('/admin/preview/')) return 'content.view'
  // A product's words are edited on their own page (/admin/products/the-ink-coat/details).
  if (/^\/admin\/products\/[^/]+\/details$/.test(path)) return 'products.edit'
  const section = ADMIN_SECTIONS.find((s) => isInSection(s.href, path))
  return section?.permission ?? null
}
