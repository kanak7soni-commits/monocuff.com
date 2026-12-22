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
 * - `figures.view`: the shop's takings: Sales figures and their download, the figures on Overview, and
 *   what each customer spent (owners and managers).
 * - `messages.send`: write to a customer from an order, a return, a complaint or their page; send a
 *   message again, send a test email to oneself, and try the waiting messages now. Everyone: whoever
 *   answers the customer can send the message they are missing.
 * - `orders.fulfil`: Mark packed, Ship (shipment, delivery code, first tracking event), Add
 *   tracking event, Mark delivered; a failed delivery attempt and a parcel returned to us; hold and
 *   release; and putting right a step of these (back to To pack, the courier or AWB, the latest
 *   tracking update).
 * - `orders.note`: add an internal note to an order, and remove one's own.
 * - `orders.edit`: take an order (New order), correct an order's details, change an item's size, mark
 *   an unpaid order as paid another way, undo Delivered, record a courier's cash on delivery payment
 *   and remove anyone's note (owners and managers: these change what a customer pays or gets).
 * - `orders.cancel`: cancel an order before it is shipped, or once its parcel came back or was lost
 *   (restocks; a paid order gets a refund), cancel one of its items, and release an unpaid one.
 * - `orders.export`: download orders and returns as a spreadsheet, and a month's GST (they hold
 *   customers' personal data and the shop's takings).
 * - `refunds.issue`: record a refund against an order, a return or a payment marked refund due.
 * - `returns.process`: book a return for a customer; change an item's outcome or the pickup; Mark
 *   picked up, Mark received (accepted or refused, back into stock or not), Send the new size, Send
 *   back what was refused, Mark exchanged; save the account a refund goes to.
 * - `returns.cancel`: cancel a return, close one without a refund, and book one that the policy does
 *   not allow (owners and managers: these end a customer's request, or go past what was promised).
 * - `customers.edit`: change a customer's name, mobile number and email address, stop cash on delivery,
 *   withdraw a consent for them, download the list or one customer's data, and erase it (owners and
 *   managers: these change who can sign in, and take personal data out of the office).
 * - `complaints.view`: open Complaints; `complaints.record`: record one, acknowledge it and add notes;
 *   `complaints.answer`: give the shop's answer (owners and managers: it is the company's word).
 * - `history.view`: everyone's changes in the office, and their download.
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
 * - `settings.policies`: the Shop status screen; the Policies screen: the money rules (delivery and cash
 *   on delivery fees, free delivery, express, the payment limits), the return window and the service
 *   promises; and the Delivery screen: working days, holidays, delivery times, PIN codes and couriers.
 *   Restore a version of these (owners and managers: STITCHFORD.md §5).
 * - `settings.edit`: store details, contact and legal details, appearance and office notices; restore a
 *   version of these.
 * - `newsletter.manage`: see, add, export and remove newsletter subscribers, and mark them as left.
 */
export const PERMISSIONS = {
  'overview.view': EVERYONE,
  'figures.view': MANAGERS,
  'orders.view': EVERYONE,
  'orders.fulfil': EVERYONE,
  'orders.note': EVERYONE,
  'orders.edit': MANAGERS,
  'orders.cancel': MANAGERS,
  'orders.export': MANAGERS,
  'refunds.issue': MANAGERS,
  'returns.view': EVERYONE,
  'returns.process': EVERYONE,
  'returns.cancel': MANAGERS,
  'customers.view': EVERYONE,
  'customers.edit': MANAGERS,
  'complaints.view': EVERYONE,
  'complaints.record': EVERYONE,
  'complaints.answer': MANAGERS,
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
  'history.view': OWNERS,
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
 * The line on a Settings screen for someone who may look but not change it: an assistant on Shop
 * status, Policies and Delivery, a manager or assistant on the others.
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
  manager: 'Takes, corrects and cancels orders, issues refunds, updates customers and answers complaints. Manages products, prices, discounts and customer reviews. Edits site content, policies, fees and delivery. Can view sales figures and download orders and GST figures. Cannot manage staff accounts or change other settings.',
  assistant: 'Packs and dispatches orders, processes returns and adjusts stock. Can view site content and settings but not change them. Cannot take, correct or cancel orders, issue refunds, change products, prices or discounts, or view sales figures.',
}

/**
 * The groups of the office's navigation, in order, of which one shows its sections at a time. `href` is
 * where the group's name leads: its first section, or the overview of its screens for Site and Settings. Every role can open each of these.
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
 * so it follows the table above: owners change every screen (`settings.edit`), managers the Shop
 * status, Policies and Delivery screens too (`settings.policies`), and everyone can open them
 * (`content.view`). A unit test holds the sentence to the table and to DOCUMENTS.
 */
export const GROUP_INTROS: Partial<Record<AdminGroupKey, string>> = {
  site: 'The shop’s content: home page, collections, pages, journal, menus and photographs.',
  settings:
    'Store details and policies used across the shop. Owners can change all settings, managers can change Shop status, Policies and Delivery, and all staff can view them.',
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
  { key: 'complaints', group: 'shop', label: 'Complaints', href: '/admin/complaints', permission: 'complaints.view' },
  { key: 'discounts', group: 'shop', label: 'Discounts', href: '/admin/discounts', permission: 'discounts.view', description: 'Discount codes, and offers that apply automatically.' },
  { key: 'sales', group: 'shop', label: 'Sales figures', href: '/admin/sales', permission: 'figures.view', description: 'Orders, sales and refunds for any dates, and what each product sold.' },
  { key: 'newsletter', group: 'shop', label: 'Newsletter', href: '/admin/newsletter', permission: 'newsletter.manage', description: 'Subscribers from the footer, checkout and customer accounts.' },
  { key: 'messages', group: 'shop', label: 'Messages', href: '/admin/messages', permission: 'messages.view' },
  { key: 'products', group: 'catalogue', label: 'Products', href: '/admin/products', permission: 'products.view' },
  { key: 'stock', group: 'catalogue', label: 'Stock', href: '/admin/stock', permission: 'stock.view' },
  { key: 'reviews', group: 'catalogue', label: 'Reviews', href: '/admin/reviews', permission: 'reviews.view', description: 'Reviews by customers who bought a product, published once they have been checked.' },
  { key: 'categories', group: 'catalogue', label: 'Categories', href: '/admin/categories', permission: 'content.view', description: 'Product categories: names, order and visibility.', shopHref: '/' },
  { key: 'fabrics', group: 'catalogue', label: 'Fabrics', href: '/admin/fabrics', permission: 'content.view', description: 'Fabric pages, and the fabrics in menus, search and Shop by fabric.', shopHref: '/fabrics' },
  { key: 'size-guide', group: 'catalogue', label: 'Size guide', href: '/admin/size-guide', permission: 'content.view', description: 'Size charts on the size guide page and product pages.', shopHref: '/help/size-guide' },
  { key: 'site-home', group: 'site', label: 'Home page', href: '/admin/site/home', permission: 'content.view', description: 'Everything on the home page: the main photograph, the headline, the sections and their order.', shopHref: '/' },
  { key: 'site-collections', group: 'site', label: 'Collections', href: '/admin/site/collections', permission: 'content.view', description: 'Collection introductions, pictures, filters, default sort order and Shop the look.' },
  { key: 'site-fabrics', group: 'site', label: 'Fabrics page', href: '/admin/site/fabrics', permission: 'content.view', description: 'The words of the Fabrics page, and whether the shop has a Fabrics section.', shopHref: '/fabrics' },
  { key: 'site-pages', group: 'site', label: 'Pages', href: '/admin/site/pages', permission: 'content.view', description: 'Help, legal and About pages, and campaign pages for a festival, a launch or a sale.', shopHref: '/help/delivery' },
  { key: 'site-journal', group: 'site', label: 'Journal', href: '/admin/site/journal', permission: 'content.view', description: 'Journal stories and the journal page.', shopHref: '/journal' },
  { key: 'site-menus', group: 'site', label: 'Menus and footer', href: '/admin/site/menus', permission: 'content.view', description: 'The main menu, phone menu, popular searches, social media pages and footer.', shopHref: '/' },
  { key: 'site-announcement', group: 'site', label: 'Announcement', href: '/admin/site/announcement', permission: 'content.view', description: 'The announcement bar at the top of every page, every day or for certain days.', shopHref: '/' },
  { key: 'site-wording', group: 'site', label: 'Standard wording', href: '/admin/site/wording', permission: 'content.view', description: 'The wording of Page not found, the empty bag and wishlist, searches without results, the error page and signing in. Button labels, such as Add to bag, are the same throughout the shop and cannot be changed.' },
  { key: 'site-photographs', group: 'site', label: 'Photographs', href: '/admin/site/photographs', permission: 'content.view', description: 'Photographs for the home page, collections, pages and journal.' },
  { key: 'site-addresses', group: 'site', label: 'Old addresses', href: '/admin/site/addresses', permission: 'content.view', description: 'Web addresses that send visitors to another page of the shop.' },
  { key: 'settings-status', group: 'settings', label: 'Shop status', href: '/admin/settings/status', permission: 'content.view', description: 'Whether the shop is open, not taking orders or closed, now or from a set date, and what customers see.', shopHref: '/' },
  { key: 'settings-store', group: 'settings', label: 'Store details', href: '/admin/settings/store', permission: 'content.view', description: 'Store name, logo, icon, season, and what search results and shared links show.', shopHref: '/' },
  { key: 'settings-contact', group: 'settings', label: 'Contact and legal', href: '/admin/settings/contact', permission: 'content.view', description: 'Telephone, WhatsApp, email, opening hours, company details, the address for parcels and returns, and the Grievance Officer.', shopHref: '/help/contact' },
  { key: 'settings-policies', group: 'settings', label: 'Policies', href: '/admin/settings/policies', permission: 'content.view', description: 'Return window, delivery fees, payment methods, cash on delivery, order limits, stock messages, cancelling, checkout, reviews and reply times.', shopHref: '/help/returns' },
  { key: 'settings-delivery', group: 'settings', label: 'Delivery', href: '/admin/settings/delivery', permission: 'content.view', description: 'Working days and holidays, delivery times and areas, PIN codes, couriers and the delivery code.', shopHref: '/help/delivery' },
  { key: 'settings-appearance', group: 'settings', label: 'Appearance', href: '/admin/settings/appearance', permission: 'content.view', description: 'Shop colours, heading font and wordmark letter spacing.', shopHref: '/' },
  { key: 'settings-notices', group: 'settings', label: 'Office notices', href: '/admin/settings/notices', permission: 'content.view', description: 'The email addresses notified of new orders, returns, refunds and sizes that sell out.' },
  { key: 'staff', group: 'settings', label: 'Staff', href: '/admin/staff', permission: 'staff.manage', description: 'Staff accounts, roles and permissions.' },
  { key: 'history', group: 'settings', label: 'History', href: '/admin/history', permission: 'history.view', description: 'Every change made in the office, by whom and when.' },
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
 * discounts.edit, "/admin/orders/new" orders.edit), a month's GST the right to download it, and
 * a product's details page the right to edit them ("/admin/products/the-oxford-shirt/details", products.edit).
 * Null for pages every signed-in staff member may open (sign-in, password, no access). Pages and
 * actions check again for themselves.
 */
export function permissionForPath(pathname: string): Permission | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/admin/products/new') return 'products.create'
  if (path === '/admin/products/sale' || path === '/admin/products/price' || path === '/admin/products/spreadsheet') return 'products.price'
  if (path === '/admin/discounts/new') return 'discounts.edit'
  if (path === '/admin/orders/new') return 'orders.edit'
  if (path === '/admin/orders/gst') return 'orders.export'
  // The Site and Settings overviews, and staff-only previews of drafts (/admin/preview/…).
  if (path === '/admin/site' || path === '/admin/settings' || path === '/admin/preview' || path.startsWith('/admin/preview/')) return 'content.view'
  // A product's words are edited on their own page (/admin/products/the-oxford-shirt/details).
  if (/^\/admin\/products\/[^/]+\/details$/.test(path)) return 'products.edit'
  const section = ADMIN_SECTIONS.find((s) => isInSection(s.href, path))
  return section?.permission ?? null
}
