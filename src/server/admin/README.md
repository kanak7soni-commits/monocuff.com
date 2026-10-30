# The office (/admin): foundation and how to build on it

The staff office ("Atelier office", `store.office.name`) is specified in ADMIN.md. This page is
the contract the section assignments (orders and returns, products and stock, overview,
customers, messages and staff) build on. Read CLAUDE.md, design/DESIGN.md §13 and
src/ui/README.md first.

## Where things go

| What | Where |
|---|---|
| Server code (reads, changes, transactions) | `src/server/admin/<area>.ts` with `import 'server-only'` |
| Server Actions | `src/app/actions/admin/<area>.ts` (`'use server'`) |
| Pages | `src/app/(admin)/admin/(office)/<section>/…/page.tsx` (the `(office)` route group gives the header and navigation; the address is still `/admin/<section>/…`). Each section has a provisional `page.tsx` (SectionPlaceholder): replace it. `(office)/page.tsx` is the provisional overview. Pages that stand alone (sign-in, password) are in `(bare)/`. |
| Office-only components | `src/ui/admin/<Name>/index.tsx` + `<Name>.module.css` |
| Pure helpers | `src/lib/admin-*.ts` (no request, no database; unit-tested) |
| Tests | `tests/integration/admin-<key>.test.ts`, `tests/e2e/admin-<key>.spec.ts`, unit tests in `tests/unit/` |

`src/app/(admin)/admin/layout.tsx` gives every office page `ToastRegion`, `robots: noindex` and
the title template "Orders | Atelier office" (set `export const metadata = { title: 'Orders' }`).
`(office)/layout.tsx` adds the header (selvedge, wordmark, office name, who is signed in, Change
password, Sign out), the navigation for the staff member's role and `<main id="main">`.
`(office)/error.tsx` and `(office)/not-found.tsx` render inside that frame: call `notFound()` for an
unknown order number. `(office)/[...missing]/page.tsx` sends any address no page answers
(/admin/ordrs) there too, with a 404; a section's own pages are more specific, so they always win
over it. On phones, Change password and View the shop sit under the page (the header has no room).
A component gallery is at `/styleguide/admin` (development only).

The router keeps up to three recently visited pages in the document, hidden (React Activity), and
brings back their state. Keep that in mind: a dialog left open is closed when its page is hidden
(ConfirmDialog does this), forms holding secrets are wrapped in `ResetWhenHidden`, and nothing may
rely on CSS that looks at the whole document (`:has()` on the frame) to know which page is shown.
For anything else that must happen when a page is hidden, use `useWhenHidden(callback)` (from
`@/ui/admin/ResetWhenHidden`) rather than an effect's clean-up: React's development check runs
every clean-up once as a component first appears, which would otherwise clear a form typed into
before the page was interactive.
Sign out is a plain form POST to `/admin/sign-out` (a route handler) and a full page load, so no
office page stays in memory for the next person at a shared computer.

## Data (src/server/db/schema.ts, migration drizzle/0003_admin_office.sql)

- `staff` (email unique and lower case, name, role `owner | manager | assistant`, scrypt
  `password_hash`, `active`, `must_change_password` for temporary passwords, `last_sign_in_at`).
  Never delete a staff row: the audit log refers to it. Deactivate instead.
- `staff_sessions` (id = SHA-256 of the cookie token, staff_id, created_at, last_seen_at,
  expires_at, user_agent).
- `staff_actions`, the audit log (staff_id, action, entity, entity_id, detail jsonb, created_at).
- `stock_movements` (variant_id, delta ≠ 0, `stock_after`, reason `received | correction | damaged |
  returned | exchange | order | order_cancelled | order_expired`, staff_id, order_id, return_id,
  note). Each size's history starts with its opening stock as `received` ("Opening stock"): the
  migration writes it for sizes that had stock before the office existed, and the seed for its own.
- `order_notes` (order_id, staff_id, body), never shown to customers.
- `refunds` (order_id, return_id, payment_id, amount in paise > 0, method `original | upi | bank`,
  payee jsonb for UPI or bank details, reason, status `pending | processed`, provider_ref,
  staff_id, created_at, processed_at). `payment_id` is the payment refunded: a payment whose
  events include `REFUND_DUE` (src/server/orders.ts) is settled once a refund names it.
- Indexes for the lists: orders by created_at, (status, created_at), (payment_status,
  created_at), email, mobile; returns by (status, created_at); payments' events (GIN, for
  `events @> '[{"type":"refund_due"}]'`); outbox by created_at; users by created_at;
  notify_requests by (variant_id, notified_at); refunds by (status, created_at); audit by
  (entity, entity_id, created_at) and (staff_id, created_at); stock movements by
  (variant_id, created_at).

## Roles and permissions (permissions.ts, pure)

`can(role, permission)`, `PERMISSIONS`, `permissionsFor(role)`, `sectionsFor(role)`,
`ROLE_LABELS`, `ROLE_DESCRIPTIONS`, `ADMIN_SECTIONS`, `permissionForPath(path)`.

| Permission | owner | manager | assistant | Covers |
|---|---|---|---|---|
| `overview.view`, `orders.view`, `returns.view`, `customers.view`, `stock.view`, `products.view`, `messages.view` | yes | yes | yes | Open and read the section |
| `orders.fulfil` | yes | yes | yes | Mark packed, Ship, Add tracking event, Mark delivered |
| `orders.note` | yes | yes | yes | Internal notes |
| `returns.process` | yes | yes | yes | Mark picked up, Mark received (restock or not), Mark exchanged |
| `stock.adjust` | yes | yes | yes | Stock adjustments with a reason |
| `orders.cancel` | yes | yes | no | Cancel before shipping |
| `refunds.issue` | yes | yes | no | Record a refund (order, return, or a payment marked refund due) |
| `returns.cancel` | yes | yes | no | Cancel a return |
| `products.edit` | yes | yes | no | Words, images, colours, sizes |
| `products.price` | yes | yes | no | Price and sale price |
| `products.publish` | yes | yes | no | Draft, active, archived |
| `products.create` | yes | yes | no | New products |
| `staff.manage` | yes | no | no | Add, change role, deactivate, reset password |

Hiding a button is a courtesy; the check is always on the server.

## Who is signed in (session.ts)

- `getStaff(): Promise<StaffViewer | null>`: React `cache`d, request-time (reads the cookie), so
  render inside `<Suspense>`. `StaffViewer = { id, email, name, role, mustChangePassword, sessionId }`.
- `requireStaff(permission?, next?)`: for pages. Signed out: redirect to
  `/admin/sign-in?next=…`; temporary password: to `/admin/password`; role without the
  permission: to `/admin/no-access`. Returns the `StaffViewer`.
- `authorizeStaff(permission?)`: for Server Actions. Returns `{ ok: true, staff }` or
  `{ ok: false, message }` ("Only managers and owners can do this.") to hand back as it is. Never throws.
- Cookie `store.storageKeys.staff` (`…_staff`): httpOnly, sameSite strict, secure in production,
  path `/`. The token is random; only its SHA-256 is stored. Twelve hours from the last request
  (sliding; moved on at most once a minute), seven days at most. Signing in always issues a new
  token and ends the one this browser held. Deactivating a staff member ends their sessions at once
  (the lookup requires `active`). `endStaffSessions(tx, staffId, exceptSessionId?)` ends every
  session of a staff member (use it on deactivation, role change if you wish, password reset).
- `src/proxy.ts` does the page-load redirects before anything renders (signed out, temporary
  password, section not in the role, signed-in visit to sign-in), refreshes the cookie, and sends
  `X-Robots-Tag: noindex, nofollow` on every /admin response. Pages and actions still check.

## Signing in (auth.ts)

`signInStaff(email, password, { userAgent })`: generic failure `STAFF_SIGN_IN_FAILED` ("The email
or password is not right.") for an unknown address, a wrong password or a deactivated account,
with a decoy hash so the timing does not tell them apart. Limits (src/server/rate-limit.ts): five
attempts per email address and twenty per network address in fifteen minutes, counted before the
password is checked; the fifth wrong password locks the address for fifteen minutes from the
first, even for the right password ("Too many attempts to sign in. Please try again in 12
minutes."). A successful sign-in clears that email address's count. `changeOwnPassword(current, new)`:
at least 12 characters, ends the staff member's other sessions. Actions:
`staffSignInAction`, `staffSessionAction`, `changePasswordAction` (src/app/actions/admin/auth.ts);
signing out is `POST /admin/sign-out` (same-site only).

## Writing a change: the pattern

```ts
// src/server/admin/orders.ts
import 'server-only'
export async function markPacked(staff: StaffViewer, number: string): Promise<AdminResult> {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.number, number)).for('update')
    if (!order) return refused('We could not find that order.')
    if (order.status !== 'confirmed') return refused(`Order ${number} is ${statusChip('order', order.status).label.toLowerCase()}, so it cannot be packed.`)
    await tx.update(orders).set({ status: 'packed' }).where(eq(orders.id, order.id))
    await recordAction(tx, staff, 'order.packed', 'order', number)
    return { ok: true, message: `Order ${number} marked packed.` }
  })
}

// src/app/actions/admin/orders.ts
'use server'
const schema = z.object({ number: z.string().regex(ORDER_NUMBER) })
export async function markPackedAction(_previous: AdminResult | null, form: FormData): Promise<AdminResult> {
  const access = await authorizeStaff('orders.fulfil')
  if (!access.ok) return access
  const parsed = schema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return invalid(parsed.error)
  const result = await markPacked(access.staff, parsed.data.number)
  if (result.ok) refresh()           // and revalidateTag('stock' | 'catalog', 'max') when the shop shows it
  return result
}
```

- Results: `AdminResult` from src/lib/admin-result.ts (`{ ok: true, message? } | { ok: false,
  message, fieldErrors? }`), with `invalid(zodError)` and `refused(message)`. `fieldErrors` keys
  are the form fields' `name`s; ConfirmDialog and forms show each beside its field.
- Check state inside the transaction, under `for('update')`, so two people pressing at once
  cannot ship twice. Several rows → one transaction.
- **Audit**: `recordAction(tx, staff, action, entity, entityId, detail?)` in the same transaction.
  Actions read `entity.past_tense` (`order.shipped`, `refund.issued`, `stock.adjusted`,
  `staff.role_changed`; it throws otherwise); `entityId` is what staff recognise (order or return
  number, product slug, variant id, staff id); `detail` holds what changed (`{ from, to }`, amount,
  AWB), never a password, full card or bank account number. `listActions({ entity, entityId })`
  or `listActions({ staffId })` reads the trail with `label` in words ("Marked packed") for
  `Timeline`. Add a label for each new action in `LABELS` (audit.ts).
- **Stock** (src/server/stock-movements.ts): never update `variants.stock` directly.
  `moveStock(tx, { variantId, delta, reason, staffId, orderId?, returnId?, note? })` changes
  it in one statement, refuses to go below zero (`{ ok: false, reason: 'below-zero', stock }`)
  and returns `{ before, after, backInStock }` (send Notify me messages when `backInStock`).
  `restockReturned(tx, returnId, [{ returnLineId, note }], staffId)` puts received pieces back
  (reason `returned`). The order engine writes `order`, `order_cancelled` and `order_expired` itself.
  A customer's return request moves no stock. After stock changes: `revalidateTag('stock', 'max')`.
- **Messages to customers** go through src/server/messages.ts (outbox), in the house voice. Add a
  narrowly scoped sender there per message and test it.
- **Money**: paise, `formatINR`, `<Price>`; refunds against stored order amounts, never more than
  paid minus refunded.

## Products, photographs and stock (products.ts, images.ts, stock.ts)

- **Products** (`src/server/admin/products.ts`, actions in `src/app/actions/admin/products.ts`):
  `listOfficeProducts`, `getOfficeProduct(slug)`, `productFormOptions()`; `createProduct` (a draft
  with its first colour and sizes at no stock; SKUs from the style code), `updateProductDetails`
  (the web address changes only while the product has never been in the shop),
  `updateProductPrice` (rupees typed, paise kept: the price customers pay is `products.price`, the
  full price waits in `compare_at_price` while on sale), `setProductStatus` (active needs a main
  photograph and a size in stock; publishing answers the Notify me requests of sizes in stock),
  `addColour`, `updateColour`, `moveColour`, `addSize`, `renameSize`, `moveSize`, `updateSku`.
  `/admin/products/new` is reserved: no product can take the address `new`.
- **Photographs** (`images.ts`): uploaded through the route handler
  `POST /admin/products/<slug>/photographs` (a photograph is up to 15 MB; Server Actions take 1 MB),
  which src/proxy.ts leaves out so the body is not buffered twice. `processPhotograph` checks the
  bytes (JPEG, PNG or WebP), turns it upright, makes it 2,000 px wide (at least 1,000 px), a JPEG at
  quality 86 without camera metadata, and reads its size. Files go through `src/server/storage`
  (`fileStorage()`: local disk under public/uploads, or `UPLOAD_DIR`; served by
  `src/app/uploads/[...path]/route.ts` once a production server is running). Alt text is required
  and checked (`altTextProblem`). The main photograph leads the gallery; a product in the shop keeps
  one. Removing a photograph never deletes the file: orders show what they were sold with.
- **Stock** (`stock.ts`, action in `src/app/actions/admin/stock.ts`): `listStock`, `stockCounts`,
  `getStockVariant(id)` (with its ledger), `adjustStock` (received, damaged or lost, or a count,
  refused when the stock moved since the form was opened). **`notifyBackInStock(tx, variantIds)`**
  sends the back-in-stock message (`sendBackInStock` in src/server/messages.ts) to every waiting
  Notify me request of those sizes that are in stock now and in the shop, and marks them notified,
  in the caller's transaction: call it whenever a size can come back (adjustments, restocked
  returns, cancelled orders, publishing).
- **The shop's cache** (`shop-cache.ts`): after a product change `expireCatalogue()` expires the
  'catalog' tag at once (`{ expire: 0 }`), so the next request for a collection, product page,
  search or the home page is fresh; after a stock adjustment `revalidateStock()` revalidates the
  'stock' tag in the background, as the order engine does. src/proxy.ts re-reads the list of
  product pages (at most once a second) when an address is missing from it, so a product published
  a moment ago opens at once.

## Pages: the pattern

```tsx
export const metadata: Metadata = { title: 'Orders' }
export default function OrdersPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="Orders" description="…" />
      <Suspense fallback={<Skeleton lines={8} />}>
        <OrdersList searchParams={searchParams} />
      </Suspense>
    </>
  )
}
async function OrdersList({ searchParams }) {
  const staff = await requireStaff('orders.view', '/admin/orders')
  const params = await searchParams
  const status = oneOf(params, 'status', ORDER_STATUSES)
  const sort = sortParam(params, ['placed', 'total'], { key: 'placed', dir: 'desc' })
  const page = pageParam(params)
  …
  return <><FiltersBar …/><DataTable …/><Pagination …/></>
}
```

Static parts (titles) in the shell; anything that reads the session, the database at request
time or `searchParams` inside `<Suspense>` with a quiet skeleton. Pass `now` to `Timeline` and
`formatStamp` when rendering outside a request.

## Helpers (pure, src/lib)

- `admin-query.ts`: `param`, `oneOf`, `dateParam`, `pageParam`, `sortParam`, `hrefWith(path,
  params, changes)` (changing anything but the page returns to page 1), `pageWindow`, `lastPage`.
- `admin-format.ts`: `formatStamp(date, now)` ("Today, 10:12 am", "Tuesday 27 October, 9:05 am"),
  `formatDay`, `countLabel(3, 'order')`, `bodyForStaff(template, body)` (**the Messages screen
  must show bodies through it**: it hides customers' one-time sign-in codes, which would otherwise
  let anyone in the office sign in as the customer).
- `admin-paths.ts`: `ADMIN_HOME`, `ADMIN_SIGN_IN`, `ADMIN_SIGN_OUT`, `ADMIN_PASSWORD`, `ADMIN_NO_ACCESS`,
  `safeAdminPath(next)` (office paths only), `adminSignInHref(next)`, `isAdminPath`, `isInSection`.
- `admin-result.ts`: `AdminResult`, `invalid`, `refused`.
- `staff-account.ts`: `staffEmailSchema`, `staffNameSchema`, `staffPasswordSchema` (12–256
  characters), `staffRoleSchema`, `generateStaffPassword()` ("kq7m-x3pt-9wnc-h2fd"; safe in the browser too).
- `password.ts` (Node only): `hashPassword`, `verifyPassword`, `decoyPasswordCheck` (scrypt,
  shared with customer accounts).

## Components (src/ui/admin, see also src/ui/README.md)

`PageHeader`, `AdminSection`, `DataTable`, `FiltersBar` (+ `FilterSearch`, `FilterSelect`,
`FilterDate`), `Pagination`, `StatusChip` (+ `Chip`, `statusChip`, `statusOptions`,
`stockStatus`), `KeyValue`, `Timeline` (+ `TrackingTimeline` re-exported for shipments),
`ConfirmDialog`, `AdminBare`, `ResetWhenHidden`, `AdminHeader`/`StaffMenu`, `AdminNav`. One filled primary button
per view; destructive steps go through `ConfirmDialog` with a confirm button that names the
action ("Cancel order TN-0421").

## Accounts

`npm run admin:create -- --email … --name "…" --role owner` (asks for a password, or prints a
temporary one once); `--reset-password` for an existing account. Outside production `npm run
db:seed` adds Priya Nair (owner, priya@…), Arjun Shah (manager) and Neha Kulkarni (assistant),
password `atelier-office-2026`. Expired staff sessions are deleted by the
`/api/cron/expire-orders` job (`pruneStaffSessions`).
