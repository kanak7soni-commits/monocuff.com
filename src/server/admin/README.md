# The office (/admin): foundation and how to build on it

The staff office ("Stitchford office", `store.office.name`) is specified in ADMIN.md. This page is
the contract the section assignments (orders and returns, products and stock, overview,
customers, messages and staff) build on. Read CLAUDE.md, design/DESIGN.md §13 and
src/ui/README.md first.

## Where things go

| What | Where |
|---|---|
| Server code (reads, changes, transactions) | `src/server/admin/<area>.ts` with `import 'server-only'` |
| Server Actions | `src/app/actions/admin/<area>.ts` (`'use server'`) |
| Pages | `src/app/(admin)/admin/(office)/<section>/…/page.tsx` (the `(office)` route group gives the header and navigation; the address is still `/admin/<section>/…`). `(office)/page.tsx` is the overview. Pages that stand alone (sign-in, password) are in `(bare)/`. |
| Office-only components | `src/ui/admin/<Name>/index.tsx` + `<Name>.module.css` |
| Pure helpers | `src/lib/admin-*.ts` (no request, no database; unit-tested) |
| Tests | `tests/integration/admin-<key>.test.ts`, `tests/e2e/admin-<key>.spec.ts`, unit tests in `tests/unit/` |

`src/app/(admin)/admin/layout.tsx` gives every office page `ToastRegion`, `robots: noindex` and
the title template "Orders | Stitchford office" (set `export const metadata = { title: 'Orders' }`).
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
A screen that adds something wraps its form in `FreshVisit` (`@/ui/useWhenHidden`), so the next
"Add product" opens an empty form and not the product just added. For anything else that must happen
when a page is hidden, use `useWhenHidden(callback)` (same place) rather than an effect's clean-up:
React's development check runs every clean-up once as a component first appears, which would
otherwise clear a form typed into before the page was interactive.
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
  given_out | returned | exchange | order | order_cancelled | order_expired`, staff_id, order_id, return_id,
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
`ROLE_LABELS`, `ROLE_DESCRIPTIONS`, `ADMIN_SECTIONS`, `permissionForPath(path)`; the navigation's
groups `ADMIN_GROUPS` (Shop, Catalogue, Site, Settings), `groupsFor(role)`, `sectionsInGroup(group)`.
Each section has a `group`, and Site and Settings sections a `description` (what
the screen changes on the shop, in one line) and `shopHref`. `/admin/site` and `/admin/settings` list
their group's screens with when each last changed; `/admin/preview/…` (staff-only previews of drafts)
needs content.view.

| Permission | owner | manager | assistant | Covers |
|---|---|---|---|---|
| `overview.view`, `orders.view`, `returns.view`, `customers.view`, `stock.view`, `products.view`, `messages.view` | yes | yes | yes | Open and read the section |
| `orders.fulfil` | yes | yes | yes | Mark as packed, Mark as dispatched, Add tracking update, Mark as delivered |
| `orders.note` | yes | yes | yes | Internal notes |
| `returns.process` | yes | yes | yes | Mark as picked up, Mark as received (restock or not), Mark as exchanged |
| `stock.adjust` | yes | yes | yes | Stock adjustments with a reason |
| `orders.cancel` | yes | yes | no | Cancel before shipping |
| `refunds.issue` | yes | yes | no | Record a refund (order, return, or a payment marked refund due) |
| `returns.cancel` | yes | yes | no | Cancel a return |
| `products.edit` | yes | yes | no | Words, images, colours, sizes |
| `products.price` | yes | yes | no | Price and sale price |
| `products.publish` | yes | yes | no | Draft, active, archived |
| `products.create` | yes | yes | no | New products; duplicate a product; delete one never published or ordered |
| `staff.manage` | yes | no | no | Add, change role, deactivate, reset password |
| `content.view` | yes | yes | yes | Every Site and Settings screen, Categories, Fabrics, Size guide, previews of drafts |
| `content.edit` | yes | yes | no | Home page, collections, pages, journal, menus and footer, announcement, categories, fabrics, size charts, photographs; restoring their versions |
| `settings.policies` | yes | yes | no | Policies: the money rules (free delivery, the delivery and cash on delivery fees, express on or off, the payment limits), the return window and the service promises; restoring its versions (STITCHFORD.md §5) |
| `settings.edit` | yes | no | no | Store details, contact and legal, delivery, appearance; restoring their versions |
| `newsletter.manage` | yes | yes | no | Newsletter subscribers (see, export, remove) |
| `discounts.view` | yes | yes | yes | The Discounts section: codes, offers, their dates and the orders that used them |
| `discounts.edit` | yes | yes | no | Add, change, pause, resume and remove discount codes and offers |
| `reviews.view` | yes | yes | yes | The Reviews section: what customers wrote, and what became of it |
| `reviews.moderate` | yes | yes | no | Publish a review, or say why it is not published |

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
first, even for the right password ("Too many sign-in attempts. Please try again in 12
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
    if (!order) return refused('This order could not be found. Please reload the page.')
    if (order.status !== 'confirmed') return refused(`Order ${number} is ${statusChip('order', order.status).label.toLowerCase()}, so it cannot be packed.`)
    await tx.update(orders).set({ status: 'packed' }).where(eq(orders.id, order.id))
    await recordAction(tx, staff, 'order.packed', 'order', number)
    return { ok: true, message: `Order ${number} marked as packed.` }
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
  or `listActions({ staffId })` reads the trail with `label` in words ("Marked as packed") for
  `Timeline`. Add a label for each new action in `LABELS` (audit.ts).
- **Stock** (src/server/stock-movements.ts): never update `variants.stock` directly.
  `moveStock(tx, { variantId, delta, reason, staffId, orderId?, returnId?, note? })` changes
  it in one statement, refuses to go below zero (`{ ok: false, reason: 'below-zero', stock }`)
  and returns `{ before, after, backInStock }` (send Notify me messages when `backInStock`).
  `restockReturned(tx, returnId, [{ returnLineId, note }], staffId)` puts received pieces back
  (reason `returned`). The order engine writes `order`, `order_cancelled` and `order_expired` itself.
  A customer's return request moves no stock. After stock changes: `revalidateTag('stock', 'max')`.
- **Messages to customers** go through src/server/messages.ts (outbox), in the house voice. Add a
  narrowly scoped sender there per message, its name in src/lib/admin-messages.ts, and test it. They
  leave the shop by themselves ("Sending messages" below).
- **Money**: paise, `formatINR`, `<Price>`; refunds against stored order amounts, never more than
  paid minus refunded.

## Products, photographs and stock (products.ts, images.ts, stock.ts)

- **Products** (`src/server/admin/products.ts`, actions in `src/app/actions/admin/products.ts`):
  `listOfficeProducts`, `getOfficeProduct(slug)`, `productFormOptions()`; `createProduct` (a draft
  from a name, a category and a web address, with a price and a first colour with its sizes when they
  are given; a style code left blank is made from the name, and the details not given start as the
  category says, `newProductStart`), `updateProductDetails`
  (a draft may be saved half done, a published product keeps what `missingDetails` asks for; the web
  address changes only while the product has never been in the shop, and until then the SKUs made
  from the style code follow it; given the `version` the form was opened with, details someone saved
  meanwhile are refused with `{ conflict: true }`, naming who and when), `previewProductDetails`
  (checks the same details and keeps them in `products.preview_details` for Preview changes; the
  next save clears them),
  `updateProductPrice` (rupees typed, paise kept: the price customers pay is `products.price`, the
  regular price, which is the MRP, waits in `compare_at_price` while a sale price is set; 0 is a
  draft's price still to come),
  `setProductStatus` (active needs everything in `publishProblems`, src/lib/admin-products.ts, which
  the product's page lists with a link to each field; with no stock it is published as sold out;
  publishing answers the Notify me requests of sizes in stock),
  `addColour` (a product's first colour brings its sizes), `updateColour`, `moveColour`, `addSize`, `renameSize`, `moveSize`, `updateSku`
  (a new colour or size may come with its opening stock; a colour added to a product in the shop
  starts hidden), `setOffered` (shows or hides a colour, a size, or one colour in one size: nowhere in
  the shop, kept for orders; a published product always keeps something to show and to buy) and
  `deletePart` (only a colour or size never ordered);
  `productHistory(productId)` reads its audit trail by id (whole after a draft's address changes,
  SKU changes included).
  `duplicateProduct` (a draft with another product's words, regular price, colours, sizes and
  measurements, under its own name, address and style code; no stock, sale price or badge, its
  photographs only when ticked) and `deleteProduct` (only one never published or ordered, and not
  while a page of the site shows it; its history stays). Drafts can be archived too.
  `/admin/products/new` is reserved: no product can take the address `new`.
  A field added to the details needs its words in `history-words.ts` (the type check and
  tests/unit/product-history.test.ts ask for them).
- **What a product can say of its own** (`ProductDetails`, all optional): `facts` (more lines of
  Product details), `maker` (Manufacturer or packer; `makerRows` in src/lib/product-page.ts is where a
  maker for the whole store would be read), `piecesInPack` (net quantity, price of each piece, and the
  clothing GST rate by the value of a piece, `GstRule.pieces`), `noReturns` (said on the product page,
  in the bag, at checkout, on the order and in its messages; copied to `order_lines.no_returns` when
  the order is placed; `requestReturn` then takes only `FAULT_REASONS`), `sharing` (title,
  description and photograph for search engines and shared links), `completeTheLook` and `alsoLike`
  (src/server/related.ts; an empty `alsoLike` lets the shop choose).
- **Prices in the shop** (`src/server/price-history.ts`, `src/lib/prior-price.ts`; STITCHFORD.md §5):
  never update a product's `price`, `compare_at_price` or `status` directly. `recordPrice`,
  `recordPublished` and `recordWithdrawn` store the change and the record of prices offered
  (`product_prices`) together, with the product's row locked, and work out the "was" price
  (`products.prior_price`): the lowest price of the 30 days before the reduction. The shop shows
  `priorPrice` as "was" and nothing else; the MRP (`ProductData.mrp`) is only declared under Product
  details. `price-words.ts` holds what the office says about it.
- **Photographs** (`images.ts`): uploaded through the route handler
  `POST /admin/products/<slug>/photographs` (a photograph is up to 15 MB; Server Actions take 1 MB),
  which src/proxy.ts leaves out so the body is not buffered twice. `processPhotograph` checks the
  bytes (JPEG, PNG or WebP), turns it upright, makes it 2,000 px wide (at least 1,000 px), a JPEG at
  quality 86 without camera metadata, and reads its size. Files go through `src/server/storage`
  (`fileStorage()`: local disk under public/uploads, or `UPLOAD_DIR`; served by
  `src/app/uploads/[...path]/route.ts` once a production server is running). Alt text is required
  and checked (`altTextProblem`). The main photograph leads the gallery; a product in the shop keeps
  one. Removing a photograph never deletes the file: orders show what they were sold with. While a
  product has one colour its photographs are that colour's (a technical drawing stays for every
  colour); adding a second colour first gives it any without a colour (`givePhotographsTo`), and
  the product's page says which colours have none and what customers see instead. The browser reduces
  a large photograph before it is sent (src/lib/photo-file.ts); `position` keeps a point of it in
  view in the 4:5 frame; `replaceImage` changes the file and keeps its words and its place.
- **Stock** (`stock.ts`, action in `src/app/actions/admin/stock.ts`): `listStock`, `stockCounts`,
  `getStockVariant(id)` (with its ledger), `adjustStock` (received, damaged or lost, given out, or a count,
  from which the pieces sold and still to
  be packed are taken off; refused when the stock, or what is still to be packed, moved since the form
  was opened; any adjustment that leaves the size in
  stock answers its waiting Notify me requests), `adjustProductStock` (one reason and note for every
  size of a product, all or nothing) and `listMovements` (every change, filtered). **`notifyBackInStock(tx, variantIds)`**
  (src/server/back-in-stock.ts, re-exported by stock.ts) sends the back-in-stock message
  (`sendBackInStock` in src/server/messages.ts) once per customer and size to the waiting Notify me
  requests of those sizes that are in stock now and in the shop, and marks them notified, in the
  caller's transaction: call it whenever a size can come back (adjustments, restocked returns,
  cancelled orders, publishing; the order engine calls it when an unpaid order's time to pay runs
  out and its pieces go back). Checkout refuses a piece whose product was archived or moved to
  draft after it went in the bag ("… is no longer available. Please remove it from your bag.").
- **The shop's cache** (`shop-cache.ts`): after a product change `expireCatalogue()` expires the
  'catalog' tag at once (`{ expire: 0 }`), so the next request for a collection, product page,
  search or the home page is fresh; after a stock adjustment `revalidateStock()` revalidates the
  'stock' tag in the background, as the order engine does. `expireCatalogue()` also notes the
  change (`noteCatalogueChanged`, src/lib/catalogue-changes.ts), and src/proxy.ts then reads its
  list of product pages again on the next request: an archived product answers 404 at once and a
  product just published opens at once. On another server behind the same load balancer the list
  is at most a minute old, and an address missing from it is looked up again (at most once a second).

## Orders, returns, refunds and messages (orders.ts, returns.ts, refunds.ts, messages.ts)

Actions in `src/app/actions/admin/orders.ts` and `returns.ts`; each checks the session and permission
(`authorizeStaff`), the server function checks the permission again, validates with zod, locks the
order (then the return, then sizes in variant order) in one transaction (`transact`, tx.ts: retried
after a deadlock, a thrown `Refusal` rolls back), writes the audit entry and stock movements, and
writes the customer's message to the outbox **in the same transaction** (every office sender in
src/server/messages.ts takes the transaction as its last argument), so a change is never saved
without its message nor a message written for a change rolled back. On success the action calls
`refresh()` (and `revalidateTag('stock', 'max')` when stock moved): the customer's account and
Track an order read the order at request time and show the new state on their next load.

| Step | Function | Permission | Status | Stock | Message |
|---|---|---|---|---|---|
| Mark as packed | `markPacked` | `orders.fulfil` | confirmed → packed | | |
| Mark as dispatched | `shipOrder` (a courier from Settings, Delivery and its AWB, or Own delivery without one; the courier's delivery code when it gives one; delivery date) | `orders.fulfil` | packed → shipped; shipment, delivery code as Settings, Delivery says (a 4-digit one made here to start with), first scans | | `order-dispatched`: AWB, the courier's tracking page or /track, GST invoice (and its link with an account); code to the mobile only |
| Add tracking update | `addTrackingEvent` (in transit at a place, or out for delivery; new date) | `orders.fulfil` | shipped ⇄ out_for_delivery | | `out-for-delivery` (code again), `delivery-date-changed` |
| Mark as delivered | `markDelivered` (date and time) | `orders.fulfil` | → delivered; cash on delivery captured | | `order-delivered` with the last day to return |
| Cancel order | `cancelOrder` (reason, note, `restock`: the lines that go back into stock) | `orders.cancel` | confirmed or packed → cancelled | `order_cancelled`, Notify me | `order-cancelled`; a paid order leaves a pending refund |
| Release the items | `releaseUnpaidOrder` (Overview, Unpaid orders) | `orders.cancel` | pending_payment → cancelled | `order_expired`, Notify me | |
| Issue refund | `issueRefund` (amount in rupees, method, payee, reference) | `refunds.issue` | payment status follows | | `refund-issued` with amount, where, and the day by |
| Pay a refund due | `payRefund` | `refunds.issue` | pending → processed | | `refund-issued` |
| Add note | `addOrderNote` | `orders.note` | | | |
| Mark as picked up | `markPickedUp` | `returns.process` | → picked_up | `exchange` (sizes handed over) | `return-picked-up` |
| Mark as received | `markReceived` (per line: restock, condition) | `returns.process` | → received | `returned`, Notify me | `return-received` |
| Refund return | `refundReturn` | `refunds.issue` | → refunded | | `return-refunded` |
| Mark as exchanged | `markExchanged` | `returns.process` | received → exchanged | | |
| Cancel return | `cancelReturn` | `returns.cancel` | before pickup → cancelled | | `return-cancelled` |

- **Unpaid orders** (src/server/unpaid-orders.ts) hold their items until `payment_due_by`, the time
  set in Settings, Policies (`holdMinutes`, 10 to 60). `releaseOverdueOrders()` gives up those past it:
  `getStock()` and the bag call it as they read the stock, the scheduled job and new checkouts through
  `expireStaleOrders()`, which refreshes the cached cards too.
- **Test mode**: while `PAYMENT_PROVIDER` or `MESSAGE_PROVIDER` is not a live one (`isTestPayments`,
  `isTestMessages`, src/server/env.ts) `TestModeNotice` says so on the Overview, Orders and Policies,
  and a payment taken by the test gateway is marked Test on its order. An action says its message is
  queued, never sent: the outbox is written with the change and sent once the response has gone.
- **Sending messages** (src/server/send-messages.ts, its rules at the top of the file; the providers in
  src/server/senders). A message written while its channel has a provider is due at once
  (`next_attempt_at`), and `sendAfterResponse` sends it after the response; one written without a
  provider is only kept, and stays unsent when a provider is connected later. The scheduled job
  (`/api/cron/expire-orders`) tries whatever still waits. `messageState` (src/lib/admin-messages.ts)
  gives a message's state from its times: sent, waiting, failed (given up, with `MESSAGE_PROBLEMS`) or
  not sent; `MessageStatus` (src/ui/admin) shows it with Send again wherever messages are listed.
  `sendMessageAgain`, `sendTestEmail` and `sendWaitingMessages` (src/server/admin/messages.ts,
  `messages.send`) are the office's; a sign-in code is never sent again. To connect an SMS or WhatsApp
  provider, write a `MessageSender` beside `resend.ts`, name it in src/server/env.ts and return it from
  `senderFor`. Emails are laid out by src/lib/email-html.ts from the same words as their plain text, with
  the colours, wordmark or logo and legal name of the settings (src/server/email-look.ts).
- **Refunds** (`refunds.ts`, sums in src/lib/refunds.ts): recorded against one payment, never more
  than that payment took less its refunds, nor than the order's paid less refunded, nor (a return)
  than the items sent back for a refund. A return refunds the items only: the order's delivery and
  cash on delivery fees stay paid (STITCHFORD.md §5), and the refund dialogs say what was paid for
  them; a manager can still refund them with Issue refund, and the return's page asks for that
  when an item came back for a reason that puts the fault with us (`FAULT_REASONS`: not as
  described, arrived damaged, wrong item sent), as the help page and the terms promise.
  Cancelling refunds everything taken,
  the fees included. `original` goes through the payment provider (the refund's
  id is the idempotency key): the refund is first saved as pending in its own transaction, the
  provider is asked **outside any transaction** (no row stays locked while it answers, and a
  commit that fails afterwards cannot lose the id of money already sent), then a second
  transaction marks it paid and writes the message. A provider that does not answer leaves the
  refund pending ("Refund to pay" on the order, "Pay ₹… back" on its return) and the step answers
  `{ ok: true, pending: true }`, so pressing again cannot record it twice; a return with a pending
  refund refuses a second one. A reference typed when paying means staff made the refund in the
  provider's dashboard: it is kept and the provider is not asked again. Cash on delivery goes to a
  UPI ID or bank account once staff have made the transfer and typed its reference (UTR), in one
  transaction; the audit keeps only the account's last four digits.
  `listRefundsOwed()` lists pending refunds and payments marked `refund_due` not yet covered,
  oldest first (for the overview); `refundOwedCondition()` is the same test in SQL (the orders
  list's "Refund due" filter, which also shows a checkout never placed whose payment arrived late).
- **Reads**: `listOrders`, `orderQueueCounts`, `getOrderDetail` (lines with HSN and GST, payments
  and events, shipment, returns, refunds and what is left, notes, audit, account, SKUs);
  `listReturns`, `returnQueueCounts`, `getReturnDetail`; `listMessages`, `sentTemplates`,
  `messagesAbout(reference, recipients)` (bodies through `bodyForStaff`, sign-in codes never
  searchable), `sendingStatus` (each channel's provider).
- **The GST invoice**: `/admin/orders/<number>/invoice` (the `(print)` group) renders the shop's
  `TaxInvoice` for staff once the order has shipped.

## Discounts (discounts.ts, src/lib/admin-discounts.ts)

Shop, Discounts (STITCHFORD.md §6): codes customers enter in the bag, and offers applied
automatically. What a discount takes off is worked out in one place, `src/lib/discounts.ts`; who may
use a code is `src/server/discounts.ts`; the office only writes the terms.

- `readDiscount(value)` turns the form (`DiscountFormValue`, plain strings) into terms or a sentence
  for each field: a code is 3 to 20 letters and numbers, a percentage 1 to 90, a set of items 2 to 10.
  An amount off needs a minimum order value above the amount, so an order always leaves something to
  pay. Dates are days in India: a discount that ends on 31 December lasts until midnight.
- `discountState` is what the list shows: Active, Scheduled, Paused, Ended, or Fully redeemed.
- `addDiscount`, `updateDiscount` (with the version it was read at), `setDiscountActive`,
  `removeDiscount`: each writes its audit entry and expires the `discounts` tag, so the shop follows
  at once. A discount an order used is never removed, only paused: the order keeps its label and
  amount either way. `kind` never changes after a discount is added.
- `discountEffect` works one order out beside the form ("2 × The Linen Shirt: ₹1,799 instead of
  ₹2,398, a saving of ₹599"), with the same rules the bag uses.
- A category a discount names cannot be removed (`discountsOfCategory`, src/server/admin/site/categories.ts).

## Reviews (reviews.ts, src/lib/reviews.ts)

Catalogue, Reviews (STITCHFORD.md §7): what customers wrote about items delivered to them, waiting to
be read. Writing one, and what the shop shows, is `src/server/reviews.ts`.

- `listReviews` (those to check first, then the newest; found by product, customer, order number or
  words), `reviewsWaiting`, `getReviewDetail`.
- `publishReview` and `rejectReview` decide on the **version that was read**: a review its customer
  changed meanwhile is refused, never published unread. Each writes its audit entry
  (`review.published`, `review.rejected`), works the product's average out again
  (`recountReviews`, src/server/reviews.ts) and expires the `reviews` and `catalog` tags.
- A review is not published only for one of `REJECTION_REASONS`, which its customer is told in
  their account. A low rating or an unfavourable opinion is never one (Consumer Protection
  (E-Commerce) Rules 2020; IS 19000:2022), and nobody in the office can change a customer's words.
- Reviews go with the customer's account. Code that removes customers calls `recountReviews` for each
  product they had a published review of.

## The site: settings, pages, journal, photographs (src/server/admin/site)

The office's engine for everything customers read besides the catalogue (documents with drafts,
versions, the conflict refusal, restore, the photographs library, previews) and how its screens are
built is in **src/server/site/README.md**, with the Announcement (`/admin/site/announcement`) as the
worked example. Its audit entities are `document` (the key), `page` (the address), `story` (the
address) and `media` (the photograph's id); `category`, `fabric` and `subscriber` are reserved for the
catalogue lists and the newsletter.

## Men only (no Women and Men screen)

The shop sells men's clothing only (design/STITCHFORD.md §3). The two-sided shop's Catalogue, Women and
Men screen (`/admin/sides`), its staff preview, its Server Actions, the "Worth reading again" scan,
the header's "Women is off" line and every Women or Unisex choice in the office (categories,
products, menus, journal, collections) are gone: nothing in the office can open the women's side.
`settings.sides` is pinned to `{ women: false, men: true }` by the starting settings, and every
fallback in code reads men-only (`MEN_ONLY`, src/lib/sides.ts); the shop's side of it is in
src/server/site/README.md, "Men only". A new category or product is the men's. Documents stored by
the two-sided shop still parse: their women's parts are kept and never read, and a screen shows a
one-side field only while one is stored. The marks that remain in src/lib/admin-sides.ts
(`notOnShopLine`, `hiddenFabricLine`, `waitingForLine`, …) describe a row the shop does not sell,
such as a women's piece left in an older database.

**Publishing and the page cache.** A publish expires its tags at once ({ expire: 0 }), so the next
request for any page that shows the change waits for the new words. One race remains in Next.js
itself, and is guarded:
- `'use cache'` entries are dated from the moment their work began
  (node_modules/next/dist/server/use-cache/use-cache-wrapper.js, `timestamp: startTime`), so one
  that began before the change and was stored after it is still expired by the change. Safe.
- **A page** in the page cache is dated when it is stored (`FileSystemCache.set`: `lastModified:
  Date.now()`), not when its render began. On a cold server, a background render begun by a visit
  just before a Publish can be stored just after it, with the old words, and would be served as
  fresh until it next expired. (The returns page's test in tests/e2e/site-cpages.spec.ts was long
  read as showing this race; its failures came from the test itself, which matched the first
  Publish's toast, still showing, and visited the shop before the second Publish was saved. The
  server's log showed the visit before the tags expired. The test now waits for the draft to go.)
  `src/server/page-cache.cjs` (the `cacheHandler` in next.config.ts) is Next.js's own file-system
  cache with one guard: it notes when each key was first read since it was last written, and when a
  tag is expired at once it records that tag's fence; a page written afterwards, carrying a fenced
  tag, whose first read came before the fence is served as missing once more (as an expired tag
  is), so it is drawn again before it is served. At most one extra render per page per change;
  tags revalidated in the background ('max', the stock) set no fence. A visit that arrives while
  such a render is still under way shares it (Next.js's response cache joins the requests for one
  page, node_modules/next/dist/server/response-cache), so that one visit can still show the words
  of before; the next is drawn afresh.
  tests/unit/sides-page-cache.test.ts shows the race with the built-in cache and the guard.

## Overview, customers and staff (overview.ts, customers.ts, staff.ts)

- **Overview** (`overview.ts`, pure parts in src/lib/admin-overview.ts; page `(office)/page.tsx`,
  `overview.view`): `overviewFigures(now?)` gives today and the last seven days (today included) by
  the calendar day in India: orders, sales including GST, net of GST and the average order, from the
  orders' **stored** totals (`total`, `tax_total`), never recomputed. An order counts on the day it
  was placed (`placed_at`: paid, or confirmed for cash on delivery); one cancelled since is left out
  and counted apart; a checkout never paid for has no `placed_at`. `overviewWork(limit?)` gives the
  first few of each list of work waiting and how many there are: orders to pack (oldest first),
  packed orders waiting for the courier, unpaid checkouts (still open first), refunds owed
  (`listRefundsOwed`), returns to pick up and to receive (earliest pickup first), low stock (1 to `officeLowStock()`, Settings, Policies;
  products in the shop) and sold-out sizes with Notify me requests waiting.
- **Customers** (`customers.ts`, read-only, `customers.view`): `listCustomers({ q, sort, page })`
  finds accounts by name, mobile number however typed, email address or one of their order numbers
  (sorts `joined`, `name`, `orders`, `spent`, `last`); `getCustomer(id)` gives contact details,
  consents with their dates (order updates on WhatsApp; the newsletter, with where it was signed up
  for or when it was left), saved addresses, orders placed signed in, orders placed **as a guest
  with the same email address or mobile number** (shown apart, "probably theirs"), returns of
  both, and what they spent and were refunded.
- **Staff** (`staff.ts`, actions in `src/app/actions/admin/staff.ts`, owners only, `staff.manage`):
  `listStaff`, `getStaffMember` (what they changed in the office, sign-ins left out; changes made to
  the account and by whom; devices signed in now), `addStaff` (name, email, role; a temporary
  password made on the server, returned **once** in the result, kept only as a hash, never in the
  audit), `changeStaffRole`, `deactivateStaff` (ends their sessions at once), `reactivateStaff` (a
  new temporary password: the old one is not trusted again), `resetStaffPassword` (ends their
  sessions). Both lift the sign-in lock on the email address (`clearStaffSignInLimit`, auth.ts), so
  someone locked out by wrong passwords signs in with the temporary one at once. The page keeps
  Reactivate's PasswordDialog rendered once the person is active again (`trigger.hidden`): the
  refresh after the change would otherwise unmount it and the password would never be seen. The rules (`staffChangeProblem`, src/lib/admin-staff.ts): nobody changes their own
  role, deactivates themselves or resets their own password here (Change password is for that), and
  the last active owner is never demoted or deactivated. Each change locks the active owners' rows
  and the staff member's in one statement in id order and checks again that the one acting is still
  an active owner, so two owners demoting each other at once leave one owner. Audit actions
  `staff.created`, `staff.role_changed` `{ from, to }`, `staff.deactivated` `{ sessionsEnded }`,
  `staff.reactivated`, `staff.password_reset` `{ sessionsEnded }`; `staffAuditDetail` writes them in words.

### The lists' addresses (URL conventions)

Every office list keeps its view in the address, with the names its own filters and sortable
headings write, so a link from elsewhere (the overview, a customer's page) opens exactly the view
staff would have chosen there. Changing a filter returns to page 1 (`hrefWith`).

| List | Parameters |
|---|---|
| `/admin/orders` | `q` (number, name, mobile, email), `status` (an order status), `payment` (a payment status or `refund_due`), `from`, `to` (`YYYY-MM-DD`, day placed in India), `sort` `placed` \| `total`, `dir` `asc` \| `desc`, `page` |
| `/admin/returns` | `q`, `status` (a return status), `from`, `to`, `sort` `requested` \| `pickup` \| `amount`, `dir`, `page` |
| `/admin/stock` | `q`, `state` `low` \| `sold_out` \| `waiting`, `side`, `product` (slug), `all=1` (drafts and archived too), `sort` `product` \| `stock` \| `waiting`, `dir`, `page` |
| `/admin/stock/movements` | `q` (product, colour or SKU), `reason`, `by` (a staff id), `page` |
| `/admin/customers` | `q` (name, mobile, email, order number), `sort` `joined` \| `name` \| `orders` \| `spent` \| `last`, `dir`, `page` |
| `/admin/messages` | `q` (recipient or words), `channel`, `template`, `state` `sent` \| `waiting` \| `failed` \| `unsent`, `page` |

The overview's links are `OVERVIEW_LINKS` and `ordersPlacedHref(from, to)` in
src/lib/admin-overview.ts (for example orders to pack: `/admin/orders?status=confirmed&sort=placed&dir=asc`).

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
action ("Cancel order SF-0421").

## Accounts

`npm run admin:create -- --email … --name "…" --role owner` (asks for a password, or prints a
temporary one once); `--reset-password` for an existing account. Outside production `npm run
db:seed` adds Priya Nair (owner, priya@…), Arjun Shah (manager) and Neha Kulkarni (assistant),
password `stitchford-office-2026`. Expired staff sessions are deleted by the
`/api/cron/expire-orders` job (`pruneStaffSessions`).
