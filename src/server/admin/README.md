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
password, Sign out; Find a setting), the navigation for the staff member's role and `<main id="main">`.
**Find a setting** reads the list in src/lib/office-finder.ts: every screen of `ADMIN_SECTIONS` with the owner's
other words for it, and the sections and fields of the Site and Settings screens with their ids. A new screen,
section or field goes there; tests/unit/office-finder.test.ts fails for a screen without words, an id its
screen does not have and a screen's section left out.
A form of the office is an `OfficeForm` (`@/ui/admin/OfficeForm`), whose fields wait until the page is ready.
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
- `sent_forms` (id: the key a form was sent with, content: a mark of what was entered, answer, created_at): forms
  already saved, for one sent again after a lost connection (src/server/once.ts); kept for a week. An answer that
  holds a password or an erased address is never kept.
- `staff_actions`, the audit log (staff_id, null for what a customer did to their own order; action, entity, entity_id, detail jsonb, created_at).
- `stock_movements` (variant_id, delta ≠ 0, `stock_after`, reason `received | correction | damaged |
  given_out | returned | exchange | order | order_cancelled | order_expired`, staff_id, order_id, return_id,
  note). Each size's history starts with its opening stock as `received` ("Opening stock"): the
  migration writes it for sizes that had stock before the office existed, and the seed for its own.
- `order_notes` (order_id, staff_id, body), `customer_notes` and `complaint_notes`, never shown to customers.
- What staff do with orders. `orders`: `source` (`shop | phone |
  whatsapp | stall | replacement`), `replaces_order_id`, `discount_reason` (why staff took an amount
  off), `packed_at` (null for orders packed before it was kept), `held_at` and `hold_reason`.
  `payments`: `collected_as` (`cash | upi | upi_shop`: how cash on delivery was collected; null
  for orders delivered before it was kept, which are not in Cash with the courier) and `courier_payment_id`; the payment methods `bank` and `cash` are recorded by staff only,
  with the provider `office`. `shipments` stays one row for each order: `state` (`with_courier |
  coming_back | back | lost`) says where the parcel is, and `earlier` keeps the couriers and AWBs of
  parcels that came back or were lost when the order was sent again.
- `courier_payments` (carrier, paid_on, reference, amount, staff_id): one transfer from a courier,
  covering the cash on delivery payments that name it.
- `opening_checks` (key, staff_id, created_at): what somebody has confirmed by hand in Before you open, by the
  line's key; the key `list` while an owner has hidden the list.
- `refunds` (order_id, return_id, payment_id, amount in paise > 0, method `original | upi | bank`,
  payee jsonb for UPI or bank details, reason, status `pending | processed`, provider_ref,
  staff_id (null when a customer cancelled online), created_at, processed_at, asked_until: how long the payment provider's
  answer is waited for, once it has been asked to pay the refund). `payment_id` is the payment refunded: a payment whose
  events include `REFUND_DUE` (src/server/orders.ts) is settled once a refund names it.
- `return_lines.new_size_quantity`: how many pieces of the new size have gone to the customer, at the pickup or
  afterwards, whatever came back. What is still to be sent, how the return ends and what can be returned again follow it.
- Indexes for the lists: orders by created_at, (status, created_at), (payment_status,
  created_at), placed_at (Overview and Sales figures), email, mobile; returns by (status, created_at); payments' events (GIN, for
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
| `orders.fulfil` | yes | yes | yes | Mark as packed, Mark as dispatched, Add tracking update, Mark as delivered; Record failed delivery, Mark as returned to us, Put on hold and Release from hold; Move back to To pack, Change courier or AWB, Remove latest update |
| `orders.note` | yes | yes | yes | Internal notes: add one, remove one's own |
| `orders.edit` | yes | yes | no | New order and replacements, Edit details, Change size, Mark as paid, Undo Delivered, the couriers' cash on delivery payments, removing anyone's note |
| `returns.process` | yes | yes | yes | Book a return for a customer, change an item or the pickup, Mark as picked up, Mark as received (accepted or refused, back into stock or not), Send the new size, Send back, Mark as exchanged, the refund account |
| `messages.send` | yes | yes | yes | Write to a customer from an order, a return, a complaint or their page; send a message again, a test email, or the waiting messages now |
| `complaints.view`, `complaints.record` | yes | yes | yes | Read complaints; record, acknowledge and correct one, add notes |
| `complaints.answer` | yes | yes | no | Send the shop's answer to a complaint |
| `customers.edit` | yes | yes | no | A customer's details, cash on delivery, consents, an order placed without signing in added to their account (`findOrderToAdd`, `addOrderToCustomer`), their data's download and erasure, the list's download |
| `stock.adjust` | yes | yes | yes | Stock adjustments with a reason |
| `orders.export` | yes | yes | no | Download orders and returns as spreadsheets; GST by month |
| `figures.view` | yes | yes | no | The shop's takings: Sales figures and its downloads, the figures on Overview, and what each customer spent |
| `orders.cancel` | yes | yes | no | Cancel before shipping, or once the parcel is back or lost; cancel an item; release an unpaid order |
| `refunds.issue` | yes | yes | no | Record a refund (order, return, or a payment marked refund due) |
| `returns.cancel` | yes | yes | no | Cancel a return, close one without a refund, book one after the return window or against an item's terms (with a reason) |
| `products.edit` | yes | yes | no | Words, images, colours, sizes |
| `products.price` | yes | yes | no | Price and sale price |
| `products.publish` | yes | yes | no | Draft, active, archived |
| `products.create` | yes | yes | no | New products; duplicate a product; delete one never published or ordered |
| `staff.manage` | yes | no | no | Add, edit name and email, change role, deactivate, reset password, sign out one device |
| `history.view` | yes | no | no | Settings, History and its download |
| `content.view` | yes | yes | yes | Every Site and Settings screen, Categories, Fabrics, Size guide, previews of drafts |
| `content.edit` | yes | yes | no | Home page, collections, pages, journal, menus and footer, announcement, categories, fabrics, size charts, photographs; restoring their versions |
| `settings.policies` | yes | yes | no | Shop status; Policies: the money rules (free delivery, the delivery and cash on delivery fees, express on or off, the payment limits), the return window and the service promises; Delivery: working days, holidays, delivery times, PIN codes and couriers; restoring their versions (STITCHFORD.md §5) |
| `settings.edit` | yes | no | no | Store details, contact and legal, appearance, office notices; restoring their versions; clearing the sample data |
| `newsletter.manage` | yes | yes | no | Newsletter subscribers (see, export, add, mark as unsubscribed, remove) |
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
with a decoy hash so the timing does not tell them apart. Limits (`signInRules`, on
src/server/rate-limit.ts), counted before the password is checked: the fifth wrong password for an email
address from one network locks the address out **there** for fifteen minutes from the first, even for
the right password ("Too many sign-in attempts. Please try again in 12 minutes."). Every other network
goes on signing in, so nobody who only knows the address can keep its owner out of the office; a hundred
wrong passwords for it from everywhere stop them all. Twenty attempts from one network, for whichever
addresses, stop that network. A successful sign-in clears the count on its network, and a new password
starts a new one. `changeOwnPassword(current, new)`:
at least 12 characters, ends the staff member's other sessions. Actions:
`staffSignInAction`, `staffSessionAction`, `changePasswordAction` (src/app/actions/admin/auth.ts);
signing out is `POST /admin/sign-out` (same-site only).
The forms of these pages (`useFormAnswer`, src/ui) keep the page when the connection drops, and one sent again whose
answer was lost is answered as done: a password that is already the one typed has been changed, a recovery code already
used with that password signs this browser in.

An owner who forgets the password uses a **recovery code** (recovery.ts): `createRecoveryCodes(current)`
makes ten under Change password, shown once and kept only as hashes (`staff_recovery_codes`), replacing
any earlier ones; `recoverWithCode({ email, code, password })` on `/admin/recover` (Forgotten password on
the sign-in page) uses one up, sets the new password, ends every other session and signs in, under the
same limits as signing in but counted apart: whoever has just tried every password they remember can still
use a code. Deactivating an owner or resetting their password ends their codes.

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
  const parsed = schema.safeParse(formValues(form))
  if (!parsed.success) return invalid(parsed.error)
  // Sent again after a lost connection, the form gets the answer it had (src/server/once.ts).
  const result = await sameAnswer(form, () => markPacked(access.staff, parsed.data.number))
  if (result.ok) refresh()           // and revalidateTag('stock' | 'catalog', 'max') when the shop shows it
  return result
}
```

- Results: `AdminResult` from src/lib/admin-result.ts (`{ ok: true, message? } | { ok: false,
  message, fieldErrors? }`), with `invalid(zodError)` and `refused(message)`. `fieldErrors` keys
  are the form fields' `name`s; ConfirmDialog and forms show each beside its field.
- Check state inside the transaction, under `for('update')`, so two people pressing at once
  cannot ship twice. Several rows → one transaction.
- **A form sent again** (src/server/once.ts). When the connection is lost before the answer comes back, the change
  has been made and nobody has been told, so the form is sent again. Every office form sends a key of its own, the
  same until it has been saved (`useSendOnce`, src/ui/admin), and the answer is kept with the key: the same form
  gets it once more, "Already done. " before it, and nothing happens twice. A refusal keeps nothing.
  - **Every action** runs its step in `sameAnswer(form, step)` (the site's through `done`, site/shared.ts). Without
    it the second try would be refused over the change the first has made ("You changed this order at 3:40 pm"), or
    make it twice (prices raised by 5%). Changed since, the form is a new step; with `adds`, for what is added
    under an address or a name of its own, it is refused and says what was saved. An answer that names a customer
    gives other words to keep (`kept`): the customer's data may be erased before the answer is.
  - **A step that adds something** (a refund, stock received, an offer, a complaint, a note, a photograph, an email, a
    delivery attempt, a return booked, a copy) finds nothing in the state to stop it the second time, so it also runs in
    `transactOnce(raw, input, work)` instead of `transact`: the key is kept in the step's own transaction, and the
    form is saved once even when it arrives twice at the same moment. With other contents it is refused with
    `conflict: true` and what had been saved. What such a step reads before its transaction would refuse the second
    time ("already refunded"): it asks `sentBefore(raw, input)` first. The customer's own return request does the same
    (`requestReturn`, src/server/returns.ts, with `firstAnswer`).
  - Left out are signing in and passwords (auth.ts, recovery.ts say themselves that a form sent again has been done),
    what shows a password, and reads. tests/unit/office-once.test.ts names them: a new
    action needs one of the two, or its reason there.
- **Two people at one thing**: a step that puts something in place of what a page showed sends back what it was
  opened with (`seen`, or a `version`), compares it under the lock, and answers `conflict: true` when it has been
  changed since. Who and when comes from History (`changedSince(tx, staff, entity, ref, steps)`, changed-since.ts): "Arjun Shah
  changed this order at 3:40 pm. Open the latest version to see their changes.", "You changed …" to whoever did it
  themselves in another tab, "The customer changed …" for a customer's own step. A step that leaves the words of a
  form alone (hide, pause, a move) carries no version and raises none, so it never stands in the way of that form.
- **Text from forms** is read with `textFields(form)` or `formValues(form)` (src/lib/form-values.ts), never by hand:
  a browser sends each line break of a text area as two characters.
- **Links typed with brackets**, "[size guide](/help/size-guide)", belong on written pages and in stories. Where words
  are shown as they are typed (a product, a setting, a message) they are refused beside their field as they are saved
  (src/lib/written-links.ts), and never when they are read: what was stored before stays readable.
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
  `restockReturned(tx, returnId, [{ returnLineId, quantity, already?, note }], staffId)` puts received
  pieces back (reason `returned`), or, of a return received once before, the difference, each size as a whole. What an
  order gives up before its parcel has left, without its being returned to stock, is kept with that step in History
  (`notPutBack`): nobody waits for the piece any more, so a return that brings it puts it on sale. The order engine writes `order`, `order_cancelled` and `order_expired` itself.
  A customer's return request moves no stock. After stock changes: `revalidateTag('stock', 'max')`.
- **Messages to customers** go through src/server/messages.ts (outbox), a narrowly scoped sender per
  message, in the owner's words or the starting ones (src/server/site/README.md, "The words of the
  messages", says how one is added). A kind the owner has switched off is not written: the senders of
  Out for delivery, Order delivered and Return picked up answer whether it is sent, for the action's
  result. Messages leave the shop by themselves ("Sending messages" below).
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
  draft's price still to come; a sale that has ended or begun by its own date since the page was opened is said as such,
  not as somebody's change: `seenUntil`),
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
  `/admin/products/new`, `sale`, `price` and `spreadsheet` are reserved (`RESERVED_SLUGS`): no product can take those addresses.
  A field added to the details needs its words in `src/lib/product-history.ts` (the type check and
  tests/unit/product-history.test.ts ask for them).
- **What a product can say of its own** (`ProductDetails`, all optional): `facts` (more lines of
  Product details), `maker` (Manufacturer or packer; `makerRows` in src/lib/product-page.ts reads it before
  the manufacturer in Settings, Contact and legal, and the store itself when there is neither), `piecesInPack` (net quantity, price of each piece, and the
  clothing GST rate by the value of a piece, `GstRule.pieces`), `noReturns` (said on the product page,
  in the bag, at checkout, on the order and in its messages; copied to `order_lines.no_returns` when
  the order is placed; `requestReturn` then takes only the reasons marked Our fault), `exchangeOnly` (the same,
  but another size can be asked for; `order_lines.exchange_only`; never both), `sharing` (title,
  description and photograph for search engines and shared links), `completeTheLook` and `alsoLike`
  (src/server/related.ts; an empty `alsoLike` lets the shop choose).
- **Prices in the shop** (`src/server/price-history.ts`, `src/lib/prior-price.ts`; STITCHFORD.md §5):
  never update a product's `price`, `compare_at_price` or `status` directly. `recordPrice`,
  `recordPublished` and `recordWithdrawn` store the change and the record of prices offered
  (`product_prices`) together, with the product's row locked, and work out the "was" price
  (`products.prior_price`): the lowest price of the 30 days before the reduction. The shop shows
  `priorPrice` as "was" and nothing else; the MRP (`ProductData.mrp`) is only declared under Product
  details. `price-words.ts` holds what the office says about it.
- **Sales** (`sales.ts`, src/lib/sale.ts, src/server/sale-dates.ts): `setSale` reduces several products
  by a percentage (to the whole rupee) or to one price, now or between two moments (Indian time);
  `endSale` and `clearSaleDates` undo it. Each form sends the prices and sales its page showed (`saleSeen`, by
  product in one field: `seenOfEach`), and a product changed since is left as it is. A sale to come waits in `products.next_sale_price` and
  `sale_starts_at`, an end in `sale_ends_at`; there is no scheduled job. Whoever reads prices settles
  what is due first (`settleSales`, `settleProduct`: `recordPrice` dated at the boundary, so the "was"
  rule and the record hold), and a cached read that shows a price takes `priceLife()` instead of
  `cacheLife()`, so it expires at the next boundary. Read prices in a new place the same way.
- **Several products at once** (`bulk.ts`, `BulkActions.tsx`): `changeProducts` runs the same function as
  each product's own page, one transaction a product, and answers with what was changed, what was so
  `already` and, by name, what was not and why (`ProductOutcome`, `NotChanged.tsx`): its status, its
  category, New in (and with it the badge that said so), its badge, how it is returned. Each has its
  line in the product's history with what the field held and holds (`was`, `now`). A product given
  another category, here or in its details, goes through `recordCategoryChange` (products.ts): its
  record of prices follows, and once it is back in the shop the customers waiting for a size in stock
  are told. Add to a collection is `addToPickedCollection` (site/picked-collections.ts): placed last, up
  to `PICKED_PRODUCTS_MAX`.
- **Change price** (`/admin/products/price`, `changePrices` in `bulk.ts`, src/lib/price-change.ts): the
  regular price of each product raised or lowered by a percentage or an amount, to the nearest rupee or
  to the nearest price ending in 9. It goes through `updateProductPrice`, so what the product's page
  refuses is refused here; a sale price, running or set to start, stays, and `price-words.ts` says what
  follows from the new price (the sale, its "was" price, the rate of GST). The form sends back what it
  showed of each price (`seen`): one changed since is refused, never changed twice.
- **Spreadsheet** (`spreadsheet.ts`, src/lib/product-sheet.ts, `/admin/products/spreadsheet`): the
  download has one row a size and follows the list's filters; the upload changes prices and stock only.
  `planSheet` works out every change and names the rows to check; `applySheet` makes the plan staff saw
  (its key comes back with the upload) and shows a new one when the shop has changed since. "Price when
  downloaded", "Sale price when downloaded" and "Stock when downloaded" tell an edited cell from one the
  shop has changed since: a cell that still holds its downloaded figure changes nothing, and an edited
  one is used only while the shop still has the figure it was changed from, and is named with both
  figures otherwise (a price and its sale price together or not at all). A file without these columns,
  or a row added by hand, is used as it is typed. Stock is what can still be sold, as everywhere: "Sold
  and not yet packed" stands beside it, and beside each stock change of the plan, for who has counted a shelf.
- **Photographs** (`images.ts`): uploaded through the route handler
  `POST /admin/products/<slug>/photographs` (a photograph is up to 15 MB; Server Actions take 1 MB),
  which src/proxy.ts leaves out so the body is not buffered twice. `processPhotograph` checks the
  bytes (JPEG, PNG or WebP), turns it upright, makes it 2,000 px wide (at least 1,000 px), a JPEG at
  quality 86 without camera metadata, and reads its size. Files go through `src/server/storage`
  (`storeFile()`, which answers in words when there is no place for a file; `fileStorage()`: local disk under public/uploads, or `UPLOAD_DIR`; served by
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
  stock answers its waiting Notify me requests), `adjustProductStock` (the same for every size of a
  product, with one reason and note, all or nothing) and `listMovements` (every change, filtered). **`notifyBackInStock(tx, variantIds)`**
  (src/server/back-in-stock.ts, re-exported by stock.ts) sends the back-in-stock message
  (`sendBackInStock` in src/server/messages.ts) once per customer and size to the waiting Notify me
  requests of those sizes that are in stock now and in the shop, and marks them notified, in the
  caller's transaction: call it whenever a size can come back (adjustments, restocked returns,
  cancelled orders, publishing; the order engine calls it when an unpaid order's time to pay runs
  out and its pieces go back). A product archived or moved to draft leaves every bag and wishlist for
  the quiet "No longer available" group, as a hidden one does, and checkout refuses one archived in
  the very moment the order is placed ("… is no longer available. Please remove it from your bag.").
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
| Mark as packed | `markPacked` | `orders.fulfil` | confirmed → packed; the GST invoice gets its number and date (`issueInvoice`) | | |
| Mark as dispatched | `shipOrder` (a courier from Settings, Delivery and its AWB, or Own delivery without one; the courier's delivery code when it gives one; delivery date) | `orders.fulfil` | packed → shipped; shipment, delivery code as Settings, Delivery says (a 4-digit one made here to start with), first scans | | `order-dispatched`: AWB, the courier's tracking page or /track, GST invoice (and its link with an account); code to the mobile only |
| Several at once | `markManyPacked`, `dispatchMany` (orders-together.ts: the two steps above for each order ticked, up to 100; each is done or refused on its own, and the refusals say why) | `orders.fulfil` | as above | | as above |
| Add tracking update | `addTrackingEvent` (in transit at a place, or out for delivery; new date) | `orders.fulfil` | shipped ⇄ out_for_delivery, as the latest update by time says (`stateAfter`); one recorded late only joins the tracking | | `out-for-delivery` on the day itself (code again), `delivery-date-changed` |
| Mark as delivered | `markDelivered` (date and time; cash on delivery: how it was collected and how much, never more than the total) | `orders.fulfil` | → delivered; cash on delivery captured | | `order-delivered` with the last day to return; recorded once that day has passed, it speaks of no return, and staff read that the return window has closed |
| Cancel order | `cancelOrder` (reason, note, `restock`: the lines that go back into stock) | `orders.cancel` | confirmed or packed (a parcel back with us included) → cancelled | `order_cancelled`, Notify me | `order-cancelled`; a paid order leaves a pending refund |
| Cancel this order (the customer) | `cancelOwnOrder`, `cancelTrackedOrder` (src/server/cancel-online.ts, while Settings, Policies allows it) | none | confirmed → cancelled | all of it, `order_cancelled`, Notify me | as Cancel order; the history says by the customer |
| Release the items | `releaseUnpaidOrder` (Overview, Unpaid orders; the order's page) | `orders.cancel` | pending_payment → cancelled | `order_expired`, Notify me | |
| Issue refund | `issueRefund` (amount in rupees, method, payee, reference) | `refunds.issue` | payment status follows | | `refund-issued` with amount, where, and the day by; of a refund in cash, that it was paid in cash |
| Pay a refund due | `payRefund` (after a try the provider may have paid: with a tick that it has not) | `refunds.issue` | pending → processed | | `refund-issued` |
| Withdraw refund | `withdrawRefund` (a refund not yet paid, with a reason; the same tick) | `refunds.issue` | removed | | |
| New order | `createOrder` (new-order.ts) | `orders.edit` | confirmed; a stall sale handed over: delivered | `order` | `order-confirmed`, `replacement-confirmed` or `stall-receipt` |
| Edit details | `correctOrder` (order-changes.ts: name, address, mobile, email, billing name, GSTIN, delivery date; once its invoice has gone with a first parcel, not the state, billing name or GSTIN) | `orders.edit` | GST worked out again when the state changes | | `order-updated`, when ticked |
| Change size | `changeItemSize` (not once the order has a credit note, nor Cancel item: it is cancelled and placed anew) | `orders.edit` | packed → confirmed | the new size out, the old back when ticked | `order-items-changed` |
| Cancel item | `cancelItem` (all of it, or a quantity) | `orders.cancel` | packed → confirmed; a paid order leaves a pending refund | back when ticked, Notify me | `order-items-changed` |
| Put on hold, Release from hold | `holdOrder`, `releaseHold` | `orders.fulfil` | out of To pack until released, and on the Overview under Orders on hold. A cash on delivery order placed online starts on hold (`CONFIRM_FIRST`) while Settings, Policies asks for it (`codCheck`): releasing it is the confirmation | | |
| Mark as paid | `markPaidAnotherWay` (UPI, bank transfer or cash, reference) | `orders.edit` | pending_payment → confirmed | | `order-confirmed` |
| Record failed delivery | `recordAttempt` (order-parcels.ts: reason; the courier tries again, or it is coming back) | `orders.fulfil` | → shipped; one recorded late only joins the tracking, unless the parcel is coming back | | `delivery-attempted`, unless it only joins the tracking |
| Mark as returned to us | `markReturnedToUs` | `orders.fulfil` | shipped → packed, parcel `back` | | |
| Send again | `shipOrder` with a new AWB | `orders.fulfil` | packed → shipped | | `order-dispatched` |
| Record parcel as lost | `reportLost` (send the same items again, or cancel) | `orders.cancel` | → confirmed, or cancelled | the items again; never back | `order-sent-again` or `order-cancelled` |
| Move back to To pack | `undoPacked` | `orders.fulfil` | packed → confirmed | | |
| Change courier or AWB | `changeParcel` | `orders.fulfil` | | | `parcel-changed`, when ticked |
| Remove latest update | `removeTrackingUpdate` (not while on hold: the parcel back with us would be on its way again) | `orders.fulfil` | follows the updates left (`stateAfter`), and the delivery date goes back to the one the update moved | | |
| Undo Delivered | `undoDelivered` (within a day; not after a refund recorded since the delivery, a return or the courier's payment: `deliveryStays`, which the page says in place of the button) | `orders.edit` | delivered → shipped or out_for_delivery; cash on delivery to be collected again | | `delivery-corrected`, when ticked |
| Record the courier's payment, Remove | `recordCourierPayment`, `removeCourierPayment` (courier-money.ts) | `orders.edit` | | | |
| Add note, Remove note | `addOrderNote`, `removeOrderNote` (its writer, or orders.edit; History keeps the reason, not the words) | `orders.note` | | | |
| Mark as picked up | `markPickedUp` (the day it was collected, today when left out; refused from a page that shows other new sizes to hand over) | `returns.process` | → picked_up | `exchange` (sizes handed over) | `return-picked-up` |
| Book a return | `bookReturn` (items, quantity, reason, refund or size, pickup day or sent by the customer) | `returns.process`; outside the policy also `returns.cancel` and a reason | → pickup_scheduled | | `return-scheduled` |
| Change an item | `changeReturnItem` (a refund, or another size with enough left once the return's other items have theirs; until its new size has been sent; a return without an address asks for the one to send it to) | `returns.process` | refunded → received when the item is to be refunded as well | | `return-changed` |
| Change pickup, Book a pickup | `changePickup` (day, address, mobile, courier, AWB) | `returns.process` | | | `return-pickup-changed`, when the day, address or mobile changes; it names the day, so one that has passed is refused then |
| The customer sends it | `customerSends` (courier, AWB) | `returns.process` | stays pickup_scheduled, no pickup date | | `return-sent-by-customer` |
| Mark as received | `markReceived` (per line: how many came, how many go back into stock, accepted or refused with a reason; one whose new size has left stock stays exchanged, `return_lines.new_size_quantity`, though it did not come, and cannot be refused) | `returns.process` | → received | `returned`, Notify me | `return-received`, with what was refused or missing |
| Undo Received | `undoReceived` (a return marked by mistake, whose parcel has not come; not once a refund or the courier charge has been recorded for it, or its new size or what was not accepted sent since: `receiptStays`, which the page says in place of the button; nor once an item missing from its parcel is in another return) | `returns.process` | received → picked_up, or pickup_scheduled when the customer sends it | `returned`, what had gone back; a size counted since is left as counted, and pieces no longer there are named; customers told meanwhile that a size is back, which it is not without them, wait for it again (`waitAgain`, src/server/back-in-stock.ts); pieces sold meanwhile are not put back a second time once the parcel comes | `return-corrected`, when ticked; offered when the customer had been told |
| Check items again | `undoReceived` with `again` (the parcel is here, but its items were not checked correctly; refused as Undo Received is) | `returns.process` | received → picked_up, whoever sent the parcel, until it is received again: it can neither be cancelled nor given a pickup meanwhile, and the customer still reads that it is here | none: what went back stays, and the new check moves the difference; customers told that a size is back wait for it again when that check leaves it sold out | none until it is received again |
| Send the new size | `sendNewSize` (courier, AWB, date) | `returns.process` | received → exchanged when nothing else is due (`standingAfter`); a return refunded before ends as refunded | `exchange` | `return-new-size-sent` |
| Send back to the customer | `sendBackRefused` (courier, AWB; refused, as Close is, from a page read before the check was corrected: `receiptSeen`) | `returns.process` | when nothing else is due, received → exchanged if another of its items was exchanged, else closed; a return refunded before ends as refunded, for what it refunded | | `return-sent-back` |
| The customer does not want them back | `closeReturn` with the reason `not_wanted` | `returns.cancel` | as Send back, without a parcel | | |
| Refund return | `refundReturn` (amount, the order's fees, a courier charge reimbursed) | `refunds.issue` | → refunded | | `return-refunded` |
| Reimburse the courier charge | `reimburseCourier` (amount, UTR; of a return already refunded, or with nothing to refund) | `refunds.issue` | | | none: it shows on the return in the account |
| Close without a refund | `closeReturn` (reason; once no parcel is left to send) | `returns.cancel` | received → closed, exchanged when another of its items was, or refunded again for what was refunded before | | |
| Mark as exchanged | `markExchanged` (an item came back and was accepted in exchange; a return with none is closed) | `returns.process` | received → exchanged | | |
| Cancel return | `cancelReturn` | `returns.cancel` | before pickup → cancelled | | `return-cancelled` |

- **New order** (`/admin/orders/new`, new-order.ts; the sums `newOrderFigures` and the limits
  `pastLimits` in src/lib/new-order.ts, shared by the form and the server). The items are priced and
  taxed as at checkout and the server works everything out again: a price, offer or stock changed
  since is said and nothing is placed, and so is a delivery date later than the one the form showed. An amount off takes the place of a running offer, needs a
  reason and never takes the total below ₹0. Managers may pass the cash on delivery and
  items-per-order limits (the form says so), never the stock. A replacement (`?replaces=<number>`)
  has every price at ₹0, no payment and no invoice; `/admin/orders/<number>/delivery-note` prints what
  goes with it. Its form begins with what the customer has of the order: the items in no return
  (`piecesKept`, src/server/returns.ts) and the new sizes given in exchange (`newSizesGiven`, returns.ts); an item in a
  return is left to that return, and the form says so. Replacements are left out of the sales figures. A replacement and a stall sale without
  an address are returned through customer care (`returnsThroughCare`, src/lib/office-orders.ts). An order whose
  discount covers all of it is an ordinary order with nothing to pay (`freeOfCharge`): no payment is recorded, no fee
  for cash on delivery is charged, nothing is collected at the door (`cashToCollect`) or waited for in Cash with the
  courier, and its invoice says that no payment is due. Sent again after its answer was lost, the form is told which
  order was placed; when it has been changed since, it offers to open that order or to place this one as another.
- **Two people at one order**: a form on an order's page sends what it was opened with (`seen`:
  `detailsSeen`, `itemSeen` and `itemsSeen` in src/lib/order-changes.ts, the courier and AWB, the delivery
  date), and the step compares it with the order under its lock. When someone else has changed it since,
  nothing is saved: `changedSince` (changed-since.ts) answers `conflict: true` with who and when, and the
  dialog shows it with Open latest version. So an old page never puts an old value back, or takes an item
  away twice. Issue refund sends what could be refunded when it was opened: once it has been refunded in between, by
  anybody, a second refund is given only from the latest version. Mark as packed and Dispatch, on the order's page
  and for several orders, send what is in the parcel and where it goes (`parcelSeen`): a parcel put together
  from an old page is not marked as packed or sent.
- **Whether the customer is told** is said by one helper, in every dialog before a step and in every
  answer after it: `customerTold` (src/lib/updates.ts; `customersTold` for orders dispatched together;
  in the steps `toldAfter`, and `toldWhenAsked` where Notify the customer can be unticked, order-step.ts).
  "A message is queued for the customer.", with what it holds; or, when none can reach them
  (`customerReach`, src/server/customer-reach.ts: an order taken without an email address while nothing
  is sent to mobile numbers), "This order has no email address. Please tell the customer by phone.", with
  what to give them there: the tracking number, the delivery code. A sentence written by hand would let
  staff believe that a customer has been told of a cancellation or a new date when nobody has. A return
  and a refund do the same with `returnReach`, `returnToldAfter` and `tellByPhone`, as their messages go
  by email and SMS, never on WhatsApp.
- **Items before dispatch** (src/lib/order-changes.ts): the items that stay keep the share of the
  discount they were given and the fees stay as charged, so what leaves is refunded at what was
  paid for it. These steps end with the first dispatch (`shipments` has a row); after it, an order is
  sent again whole or cancelled. The last item is cancelled with Cancel order.
- **Parcels** (src/lib/parcels.ts): `state` and the scans together say where a parcel is.
  `isComingBack` (src/lib/order-status.ts) covers both on its way back and back with us; the stage
  shortcuts leave out held orders and those coming back, which have their own (`?view=on_hold`,
  `?view=coming_back`), and the Overview lists them under Parcels returning to us. Customers read
  "Delivery not completed" and no delivery code meanwhile.
- **Cash with the courier** (`/admin/orders/cash`): cash on delivery collected by a courier in cash or
  by its own UPI, until the transfer that brings it is recorded. Money paid to the shop's own UPI,
  and orders delivered by the shop's own team, are never in it.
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
  (`/api/cron/expire-orders`) tries whatever still waits, and answers the Notify me requests that
  nothing has yet (`answerWaitingRequests`, src/server/back-in-stock.ts). `messageState` (src/lib/admin-messages.ts)
  gives a message's state from its times: sent, waiting, failed (given up, with `MESSAGE_PROBLEMS`) or
  not sent; `MessageStatus` (src/ui/admin) shows it with Send again wherever messages are listed.
  `sendMessageAgain`, `sendTestEmail` and `sendWaitingMessages` (src/server/admin/messages.ts,
  `messages.send`) are the office's; a sign-in code is never sent again. To connect an SMS or WhatsApp
  provider, write a `MessageSender` beside `resend.ts`, name it in src/server/env.ts and return it from
  `senderFor`. Emails are laid out by src/lib/email-html.ts from the same words as their plain text, with
  the colours and wordmark or logo of the settings and the owner's line at the foot
  (src/server/email-look.ts); the sender's name and the address for replies are the owner's too
  (`messageSender`), the address they come from the hosting's (`emailFrom`).
- **Completing a return** (`nextReturnStep`, src/lib/admin-orders.ts): a return received is sent its new
  size first, because until that has left stock it can sell out and its item be refunded with the others;
  then it is refunded, the items not accepted are sent back, and it is complete. A return refunded
  before its parcels have gone is still in progress (`parcelToSend` and `returnOpen`,
  src/server/returns.ts, are the same rules in SQL): the list's To complete, the Overview, the
  navigation and `stillNeeded` count it. When its unsent item is refunded after all, the items refunded
  before keep that refund (`return_lines.refund_id`), the return is received again and
  `returns.refund_amount` is only what is still due, the return fee never taken twice; once paid it holds
  both refunds. An item is said to be refunded only when a refund was paid for it (`itemsRefunded`): when
  nothing was left to refund, or the return was closed without it, no refund was due.
- **The words of the messages** are the owner's: Messages, Wording (`/admin/messages/wording`, a page for each
  message and one for the sender and closing words; `content.view` to read, `content.edit` to change). How
  they are kept and checked is in src/server/site/README.md, "The words of the messages".
- **Refunds** (`refunds.ts`, sums in src/lib/refunds.ts): recorded against one payment, never more
  than that payment took less its refunds, nor than the order's paid less refunded, nor (a return)
  than the items sent back for a refund. A return refunds the items accepted, less the order's return
  fee if it has one, and never more than is left of what was received for the order: its open returns
  share that, the first booked coming first, and are counted again (`recountReturns`,
  src/server/returns.ts) whenever an item, a return or a refund of the order changes. The dialog of a
  return's refund has a tick to refund the delivery and cash on delivery fees too,
  ticked to start with when a reason marked Our fault (Settings, Policies; kept on
  `return_lines.our_fault`) is among the items, and a tick for the customer's own courier charge, up to
  the limit the order was placed with (`courierChargeOf`, src/lib/return-terms.ts; all of it when the fault is
  ours), kept on the return as an expense and never as part of the refund. The charge can also be recorded by
  itself, for an exchange or a receipt that comes after the refund.
  Cancelling refunds everything taken,
  the fees included. `original` goes through the payment provider (the refund's
  id is the idempotency key): the refund is first saved as pending in its own transaction, the
  provider is asked **outside any transaction** (no row stays locked while it answers, and a
  commit that fails afterwards cannot lose the id of money already sent), then a second
  transaction marks it paid and writes the message. A provider that does not answer leaves the
  refund pending ("Refund due" on the order and on its return) and the step answers
  `{ ok: true, pending: true }`, so pressing again cannot record it twice; a return with a pending
  refund refuses a second one. The same form sent again after a lost connection gets the first answer
  (`transactOnce`; `keepAnswer` puts "refunded" in place of "due" once the provider has paid). A reference typed when paying means staff made the refund in the
  provider's dashboard: it is kept and the provider is not asked again.
  **While the provider is asked** (`refunds.asked_until`, two minutes), nobody else can pay or withdraw the refund;
  after a try that brought no answer it may have been paid all the same, so paying it another way, or withdrawing it,
  asks for a tick that the provider has not made it (`NOT_MADE_BY_PROVIDER`). Should its answer come after all
  (`stillToPay`): a refund withdrawn meanwhile is put back in the books, since the money has gone; one already paid
  another way, or one there is no longer room for, is written in History (`refund.also_sent`, with the provider's
  reference) and staff are told to check whether the customer has been refunded twice.
  Cash on delivery goes to a UPI ID or bank account once staff have made the transfer and typed its
  reference (UTR), in one transaction; the audit keeps only the account's last four digits, or a UPI ID in part.
  The customer of an order paid in cash can give that account with the return, and give or change it
  on the return in their account until the refund is paid (`giveRefundAccount`, src/server/returns.ts;
  the checks are shared, src/lib/refund-account.ts; the history says "the customer"). Pages, messages
  and the history show it in part; until the refund is paid the Refund dialog alone shows it in full,
  for the transfer, and sends back `accountMark`, so a refund is refused when the account has changed
  since the page was opened. The record of a refund paid by UPI keeps the whole UPI ID, and a bank
  account's last four digits.
  `listRefundsOwed()` lists pending refunds and payments marked `refund_due` not yet covered,
  oldest first (for the Overview); `refundOwedCondition()` is the same test in SQL (the orders
  list's "Refund due" filter, which also shows a checkout never placed whose payment arrived late).
  Such a payment came for an order already placed, which may still stand, or after its order was
  cancelled: `whyRefundDue` (src/lib/refunds.ts) says which wherever the office names it.
- **Two people at one return, or one customer**: Change pickup, The customer sends it, an item's outcome,
  Mark as picked up, Send the new size, Refund, the refund account and Edit customer send back what their page
  showed (`seen`: `pickupSeen`, `newSizesSeen`, `outcomesSeen` with the amount due, `accountMark`, `asSeen`),
  which is compared under the lock. When it has been changed since, nothing is saved (`conflict: true`; the dialog offers Open latest
  version), so an old page never puts an old address, mobile number or account back, never takes a size from stock
  that the parcel does not hold, and never closes a return with an item still unpaid. A return's refusal says who
  changed it and when (`changedSince`, changed-since.ts), the customer included; a customer's names nobody, as customers
  change their details in their account too.
- **What is told of an exchange** comes from one place (src/lib/sizes.ts: `newSizeInWords` and its neighbours, for the
  office, the account and the messages): how many pieces, of which size, and that they are replacements when the size
  stays the same. What was refunded, exchanged or sent back, and so how the return ended, is `returnOutcome`
  (src/lib/admin-orders.ts) and `standingAfter` (returns.ts); no screen or message works it out for itself.
- **Reads**: `listOrders`, `orderQueueCounts`, `getOrderDetail` (lines with HSN and GST, payments
  and events, shipment, returns, refunds and what is left, notes, audit, account, SKUs);
  `listReturns`, `returnQueueCounts`, `getReturnDetail`; `listMessages`, `sentTemplates`,
  `messagesAbout(reference, recipients)` (bodies through `bodyForStaff`, sign-in codes never
  searchable), `sendingStatus` (each channel's provider, and the name and addresses of emails).
- **The GST invoice**: src/server/invoices.ts numbers it: `issueInvoice(tx, orderId)` gives the order its
  number and date once, as it is marked as packed (a stall sale handed over: as it is placed), from a
  counter for each financial year (`document_counters`, locked while it moves), and is the only code that
  numbers anything. A replacement has none. An order moved back or changed before it is dispatched keeps its
  number and date, and the invoice follows the change. Once it has gone with a parcel it stays as the
  customer received it, even when that parcel comes back or is lost: another state, billing name or GSTIN is
  refused, and a corrected delivery name or address leaves the first as the billing address. A refund paid
  on an invoiced order issues a credit note in a series of its own (`creditRefund`, `creditCancelled`; the
  rows are worked out in src/lib/credit-note.ts and kept in `credit_notes`), printed at
  `/admin/orders/<number>/credit-notes/<id>` and listed on both order pages; from then on the order's items
  and state can no longer be changed.
  How much a refund takes off is `creditForRefund`'s to say, whichever refund is paid first: for a return,
  what was refunded for it, whatever else the customer paid by mistake; for a second payment given back,
  nothing; for an item cancelled before dispatch, nothing more, as the invoice lost it then; for any other,
  what the invoice claims above the money kept. A refund for the reason Duplicate payment goes against the
  payment marked `refund_due`, so the order itself stays paid.
- **Paper** (the `(print)` group): `/admin/orders/<number>/invoice` renders the shop's `TaxInvoice`
  for staff once the order is packed (`hasInvoice`, src/lib/office-orders.ts; customers open theirs once
  it has been dispatched, `customerHasInvoice`). `/admin/orders/packing-slips` (one to a page, no amounts), `/labels` (A6, four to an
  A4 sheet, or one to a 100 × 150 mm label: `LabelSize`, src/ui/admin/LabelSheets, remembered in the browser),
  `/invoices` (the same `InvoiceSheet` as the single page, one order to a sheet, a replacement's delivery note; an
  order without one is named with the reason, `noInvoiceReason`) and `/picking-list` (every size to collect, orders
  on hold left out) read the orders named in `?orders=SF-0419,SF-0420` (`numbersFrom`, `hrefForOrders`: up to 100); order-papers.ts reads them,
  src/lib/office-papers.ts words them.
- **Downloads** (`orders.export`; download.ts checks the staff member and records it): `/admin/orders/export`
  and `/admin/returns/export` give the list as it is filtered, a row for each order or item returned (order-export.ts;
  columns and safe cells in src/lib/office-downloads.ts). A file holds all of its list, however long: the rows of
  orders, returns and History are read 2,000 at a time (`longList`) while the file is sent. `/admin/orders/gst` shows a
  month's GST and `/admin/orders/gst/export` its two files, invoices and credit notes, each by the date it
  was issued (gst.ts). Orders paid in test mode are left out and counted. `/admin/sales/export` (`figures.view`)
  gives the sales of its dates by product, or by day or month (`part=date`). A link to a download has no
  `download` attribute: signed out, it leads to the sign-in page, and from there to the screen it is on
  (`adminPageOf`, src/lib/admin-paths.ts).

## Discounts (discounts.ts, src/lib/admin-discounts.ts)

Shop, Discounts (STITCHFORD.md §6): codes customers enter in the bag, and offers applied
automatically. What a discount takes off is worked out in one place, `src/lib/discounts.ts`; what an
order comes to with it, for the way it is delivered and paid, in `src/lib/bag-pricing.ts`; who may
use a code is `src/server/discounts.ts`; the office only writes the terms.

- `readDiscount(value)` turns the form (`DiscountFormValue`, plain strings) into terms or a sentence
  for each field: a code is 3 to 20 letters and numbers, a percentage 1 to 90, a set of items 2 to 10.
  The types are a percentage, an amount, a price for several items, a percentage off several items,
  buy some and get some free, and free standard delivery.
  An amount off needs a minimum order value above the amount, so an order always leaves something to
  pay. Dates are days in India: a discount that ends on 31 December lasts until midnight. Under the
  form the editor shows what customers read, from the shop's own functions: the label
  (`discountLabel`) and the end and the limit for each customer (`discountConditions`).
- `discountState` is what the list shows: Active, Scheduled, Paused, Ended, or Fully redeemed.
- `addDiscount`, `updateDiscount` (with the version it was read at), `setDiscountActive`,
  `removeDiscount`: each writes its audit entry and expires the `discounts` tag, so the shop follows
  at once. A discount an order used is never removed, only paused: the order keeps its label and
  amount either way. `kind` never changes after a discount is added.
- `discountEffect` works one order out beside the form ("2 × The Linen Shirt: ₹1,799 instead of
  ₹2,398, a saving of ₹599"), with the same rules the bag uses.
- A discount covers every item, categories, one hand-picked collection or chosen products (one way at a
  time, a rule of the table too). The rules get plain product ids (`withCoverage`); a product removed or
  archived simply leaves them. A category or collection a discount names cannot be removed
  (`discountsOfCategory`, `discountsOfCollection`), and the refusal says which discount.
- `goods`, what the items are called, is empty until staff type something: `goodsWord` then follows what
  is covered. `wordFits` tells the editor when a typed word names something else in the shop.
- `shown` lists a code on the pages of the products it covers and in the bag, only while this customer can
  use it (`shownCodes`, `codesOnProduct`, `codesInBag`): asked at request time, never in a cached page.
- `onlineOnly` keeps a discount to UPI, cards and net banking. An order moved to cash on delivery on its
  payment page is priced again without it (`src/server/order-in-cash.ts`).
- Free delivery is kept on the order as `delivery_discount`, the fee that was not charged; `delivery_fee`
  is what was, so papers, GST and refunds need nothing more.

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
versions, the conflict refusal, restore, the photographs library, previews, the date a written page
shows) and how its screens are built is in **src/server/site/README.md**, with the Announcement
(`/admin/site/announcement`) as the worked example. Its audit entities are `document` (the key), `page` (the address), `story` (the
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
request for any page that shows the change waits for the new words. Next.js itself leaves one race and
one gap, and both are closed:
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
  cache with one guard: it notes when each key was first read since it was last written, takes the
  page's words as read then, and serves a page one of whose tags expired after that as missing (as
  an expired tag is), so it is drawn again before it is served. At most one extra render per page
  per change; tags revalidated in the background ('max', the stock) do not count. A visit that arrives while
  such a render is still under way shares it (Next.js's response cache joins the requests for one
  page, node_modules/next/dist/server/response-cache), so that one visit can still show the words
  of before; the next is drawn afresh.
  tests/unit/page-cache.test.ts shows the race with the built-in cache and the guard.
- **A new start, and a second copy of the shop.** Next.js remembers which tags have expired in memory
  only (`tagsManifest`), while a server of one's own keeps the pages on its disk. Started again, it
  would serve them as they were before a change for as long as they live (up to a day), and so would a
  second copy, which nobody has told. So `expireTags` writes each tag down with its time once the
  answer has gone (`noteExpired`, src/server/expired-tags.ts; the table `expired_tags`), and every copy
  reads what is new before it answers (`hearExpired`, from src/proxy.ts): before its first page, and
  then at most every two seconds. At its start a tag counts as expired when it did, so that the pages
  drawn since stay; later, everything the copy has counts as of before. A page drawn by the build
  counts as read when the build began: the build reads what its pages share once and draws them all
  with it, so a change saved while a new version is being built is in none of them. The stock's tag is not written
  down: cards may be an hour behind, and the product page reads the stock itself.
  tests/integration/expired-tags.test.ts and tests/e2e/two-copies.spec.ts.
- **On Vercel** the host keeps the pages, and hears of an expired tag from a handler of its own, which
  Next.js uses only while the shop sets none (`globalThis[Symbol.for('@next/cache-handlers')]`,
  node_modules/next/dist/server/lib/incremental-cache). So `cacheHandler` is left out there
  (`hostKeepsPages()`, src/lib/hosting.ts), and the guard with it. In its place `expireTags`
  (shop-cache.ts) expires the tags once more ten seconds after the answer: by then a page begun
  before the change has been stored, and every running copy of the shop has heard of it. Every
  `{ expire: 0 }` goes through `expireTags` (tests/unit/publishing.test.ts).

## Overview, customers and staff (overview.ts, customers.ts, staff.ts)

- **Overview** (`overview.ts`, pure parts in src/lib/admin-overview.ts; page `(office)/page.tsx`,
  `overview.view`): `overviewFigures(now?)` gives today and the last seven days (today included),
  counted as Sales figures counts them (below), for those with `figures.view`; an assistant's Overview
  starts at what needs attention. `overviewWork(limit?)` gives the first few of each
  list of work waiting and how many there are: complaints to answer, orders to pack (oldest first),
  packed orders waiting for the courier, unpaid checkouts (still open first), refunds owed
  (`listRefundsOwed`), returns to pick up (earliest pickup first) and to receive (picked up, or sent by the customer), low stock (1 to `officeLowStock()`, Settings, Policies;
  products in the shop), sold-out sizes with Notify me requests waiting, and drafts of the site
  that nobody has published or scheduled (`draftsWaiting`, site/waiting.ts); deliveries running late
  (`isRunningLate`, src/lib/order-status.ts: from the day after the delivery date), returns to complete (received, or
  refunded with a parcel still to send), with the working days left of the days the shop promises (`workingDaysLeft`),
  and messages to customers that could not be sent in the last `FAILED_DAYS` days (`failedMessages`, messages.ts); a notice
  at the top says when the provider takes none (`sendingStatus().held`). The page reads
  itself again each minute while it is open. `navigationCounts()` gives the counts beside Orders and
  Returns in the navigation: orders to pack, and returns with something still to do (`returnOpen`).
- **Before you open** (`before-opening.ts`, pure parts in src/lib/before-opening.ts, `_shell/BeforeYouOpen.tsx`):
  what to do before the first order, at the top of Overview for managers and owners (`settings.policies`)
  until nothing is left or an owner hides it (`settings.edit`; Settings says who did, and shows it again).
  `OPENING_ITEMS` holds each line: its group, its words, the field or screen where it is done, who may
  do it, and the button that settles it by hand. A line is done when the shop itself shows it
  (`OpeningFacts`: a saved value is no longer the starting one, a provider is connected), or when
  somebody who may do it confirms it (`opening_checks`, with who and when; written in History). A new
  stand-in or connection gets its line here. The details of Settings, Contact and legal still at their
  starting value, and not confirmed, are marked Sample there (`sampleContactValues`).
- **Sales figures** (`/admin/sales`, `figures.view`; `figures.ts`, pure parts in src/lib/sales-figures.ts):
  what was sold and refunded between two days in India. `salesByDate(period)` gives the totals and a
  row for each day, or for each month of more than 31 days; `salesByProduct(period)` each product with
  its colours and sizes: sold, returned since, the amount after discounts, the stock now. A product is
  known by its id, so its sales follow it through a new name or address and into the archive; one no
  longer in the catalogue keeps the name it was sold under. This is the one place that decides what
  counts, and `FIGURES_COUNT` says it on both screens. An order counts on the day it was placed
  (`placed_at`: paid, or confirmed for cash on delivery), at its **stored** totals (`total`, `tax_total`),
  never recomputed; a checkout never paid for has no `placed_at`. Cancelled orders and orders paid in
  test mode (`testPaidOrders`, order-export.ts) are left out and counted apart, and replacements are left
  out. A refund counts on the day it was paid, for what it takes off an order in the sales: what gives
  back the money of a cancelled order or item, or of a payment made twice, is said apart
  (`otherRefunds`). `refundsOffTotal` (refunds.ts) says how much of each refund that is, whatever reason
  it was given, for the customer's page (`refundedOffTotals`) and the orders download too: everywhere a
  total less what was refunded is the money kept, as a credit note leaves the invoice. The database adds
  it all up (`orders_placed_idx`).
- **Customers** (`customers.ts`, `customers.view`): `listCustomers({ q, kind, orders, spent, last,
  newsletter, sort, page })` lists accounts and guests in one list: a guest is everyone who ordered
  signed out with one mobile number, and is addressed by its digits (`/admin/customers/919820041873`,
  `guestRef`, src/lib/admin-customers.ts) until an account has that number. An order number finds its
  customer, placed signed in or not. `exportCustomers` is the
  same list as a download. `getCustomer(id)` gives contact details, consents with their dates, saved
  addresses, how they sign in, orders (those placed signed out with the same mobile number or
  confirmed email address apart), returns, notes, and what they spent and were refunded. What a customer
  spent, as a figure, filter, sort and column of the download, needs `figures.view`.
- **Whose order, whose data** (src/server/customer-data.ts, used by the list, a customer's page, their data file,
  erasing and the unused accounts, so that they agree). An order placed signed out is an account's
  when it carries what signed the account in at the time (`guestOrdersOfAccounts`). `customerPerson`
  gives a customer's orders and contacts: a number or address of theirs is their own when they sign in
  with it, or when nobody else has it (`contacts`); of one that somebody else has too (`shared`) only
  the messages and complaints that name one of their orders or returns are theirs. **An address or number the customer
  only typed** (`typed`: never confirmed by a sign-in, in the account or on an order) may be somebody else's by one wrong
  letter: of it, too, only what names their orders and returns is theirs, and the newsletter only when they joined it
  in the account or with an order of theirs. When more is held for it, their page names the address (`heldApart`) and the
  copy of their data says so; staff who know that it is the customer's give it out with a download of its own, or erase it
  with a tick (`confirmed`, written in History). `users.former_contacts`
  keeps the numbers and addresses an account had before, written wherever they change (`formerContactsAfter`,
  src/lib/former-contacts.ts). A customer's newsletter is asked of `accountNewsletter` (src/server/newsletter.ts), which
  leaves out one that a stranger joined with an address the account has only typed.
- **Changes to a customer** (`customer-changes.ts`, `customers.edit`): name, mobile and email. What a
  customer signs in with (`users.mobile`, or `users.email` once `email_verified_at` is set) can be
  changed but not removed, and belongs to one account; changing it signs them out everywhere, and the
  old and the new one are told (`toldOfNewDetails`, customer-reach.ts; a customer without an email address, while no
  SMS are sent, is told by phone, and the dialogs and answers say so). The newsletter goes along to a new address (`setAccountNewsletter`,
  src/server/newsletter.ts); the answer says when that one has unsubscribed. No cash on delivery
  (`cod_blocks`, by contact; src/server/cod-blocks.ts tells checkout): stopped for the number and address
  they use now, and lifted from every contact it was put on and every other that is theirs alone
  (`codContacts`, which the page reads too). Withdrawing a consent (updates on WhatsApp end for the orders
  still on their way as well: `stopWhatsappOnOrders`, src/server/order-updates.ts, as they do in the account), notes (`orders.note`; shown on their
  orders too).
  `customerFile` is a copy of their data as one page. **Erasing** has one way, src/server/customer-data.ts:
  `customerPerson` (everything that is theirs), `stillNeeded` (an order, return, refund, parcel or complaint
  still open: nothing is erased yet), `eraseCustomer`. Orders, returns, invoices and answered complaints stay.
  An erased order can still be returned or refunded: what is written to the customer about it, and an account
  saved for its refund, go 48 hours after nothing about it is open (`forgetErasedOrders`, with the scheduled job).
- **Unused accounts** (src/server/unused-accounts.ts, run by `/api/cron/expire-orders`): accounts with
  no sign-in, visit or order (placed signed in or not) for the years in Settings, Policies are sent a notice, and erased by the
  same steps 48 hours after `outbox.sent_at` of that notice. A notice never sent closes nothing. The
  Customers page says how many accounts are due.
- **Old personal data** (src/server/old-data.ts, run by `/api/cron/expire-orders`; the periods, and the words of
  the privacy policy made from them, src/lib/retention.ts): customers' sessions that have ended, with the
  guest's bag and wishlist, sign-in codes a day after they expired, messages two years after they were written,
  complaints three years after the answer, sign-ins and downloads in History after a year
  (`ACCESS_ACTIONS`, audit.ts: a new download joins them) and Notify me requests 90 days after they were
  answered, or a year after they were made when the size has not come back; and, with them, the answers kept for the office's forms after a week (`SENT_FORM_DAYS`). A return completed three years ago keeps what belongs to its order, and loses its pickup address, the
  comments, the reasons an item was refused or a late return accepted, the refund account and the AWB numbers:
  its page says “No longer kept”. The notes written on it go too, and its entries in History (`staff_actions`
  of the entity `return`) keep who did what and when: what an entry says in words, a parcel's number or an account
  is taken out of its `detail` (`lateReason`, `note`, `awb`, `account`, and `refusal` and `note` of its lines; a
  new entry uses these names), and the note of its stock movement. What still waits (a message, a complaint, a
  request, a return with a refund or parcel to come) stays, however old. Code that reads any of these must not
  count on an old one being there.
- **Sample data** (`sample-data.ts`, `settings.edit`): Settings, Store details offers to clear the
  seeded orders and customers while they exist. A sample order is known by the payment the seed gave
  it (`pay_seed_<number>`), a sample customer by mobile number and email address together.
- **Complaints** (`complaints.ts`, src/lib/complaints.ts): recorded with a reference number (GR-0001,
  `complaint_number_seq`), acknowledged within 48 hours (`complaint-acknowledged`, with a copy) and
  answered within one month (`complaint-answered`), as /legal/grievance promises. The answer is final,
  and three years after it the complaint is deleted. Its messages go to one address, the email address or
  else the mobile number: correct that after the acknowledgement, or the time it was received so that the day
  of the answer moves, and the acknowledgement is sent again.
  When none can reach the customer (`complaintReach`), the page, the dialogs and the answers ask staff to
  give the reference number by phone and to send the answer in writing. The form to correct one sends back
  what it was opened with (`complaintSeen`), as an order's do.
- **Office notices** (`office-notices.ts` for the screen, src/server/office-notices.ts for the
  messages): each address in Settings, Office notices is emailed about new orders, returns booked,
  refunds to pay and sizes an order sells out (`office-*` templates). They never carry the customer's
  details. The list is empty to start.
- **History** (`history.ts`, `history.view`): the whole audit log by day, with filters and a
  download. Names and links come from `subjectsOf` (audit-subjects.ts; a product by its id,
  `detail.productId`, so that an entry still leads to it once its address has changed), the words from
  `historyDetail` (src/lib/admin-history.ts): give a new entity both, and a place in
  `HISTORY_SECTIONS`.
- **Staff** (`staff.ts`, actions in `src/app/actions/admin/staff.ts`, owners only, `staff.manage`):
  `listStaff`, `getStaffMember` (what they changed in the office, sign-ins left out; changes made to
  the account and by whom; devices signed in now), `addStaff` (name, email, role; a temporary
  password made on the server, returned **once** in the result, kept only as a hash, never in the
  audit), `changeStaffRole`, `deactivateStaff` (ends their sessions at once), `reactivateStaff` (a
  new temporary password: the old one is not trusted again), `resetStaffPassword` (ends their
  sessions). Someone locked out by wrong passwords signs in with the temporary one at once: the
  attempts are counted for a password (`signInRules`, auth.ts). The page keeps
  Reactivate's PasswordDialog rendered once the person is active again (`trigger.hidden`): the
  refresh after the change would otherwise unmount it and the password would never be seen. The rules (`staffChangeProblem`, src/lib/admin-staff.ts): nobody changes their own
  role, deactivates themselves or resets their own password here (Change password is for that), and
  the last active owner is never demoted or deactivated. Each change locks the active owners' rows
  and the staff member's in one statement in id order and checks again that the one acting is still
  an active owner, so two owners demoting each other at once leave one owner. Audit actions
  `staff.created`, `staff.role_changed` `{ from, to }`, `staff.deactivated` `{ sessionsEnded }`,
  `staff.reactivated`, `staff.password_reset` `{ sessionsEnded }`, `staff.updated`, `staff.signed_out`; `staffAuditDetail` writes them in words.

### The lists' addresses (URL conventions)

Every office list keeps its view in the address, with the names its own filters and sortable
headings write, so a link from elsewhere (the overview, a customer's page) opens exactly the view
staff would have chosen there. Changing a filter returns to page 1 (`hrefWith`).

| List | Parameters |
|---|---|
| `/admin/orders` | `q` (number, name, mobile, email, AWB, product, colour or SKU, city or PIN code), `status` (an order status), `payment` (a payment status, `refund_due` or `with_courier`), `method` (a way to pay), `delivery` (`standard`, `express`), `courier` (its name), `source` (`shop`, `phone`, `whatsapp`, `stall`, `replacement`), `view` (`on_hold`, `coming_back`, `late`), `orders` (numbers separated by commas), `from`, `to` (`YYYY-MM-DD`, day placed in India), `sort` `placed` \| `arrives` \| `total`, `dir` `asc` \| `desc`, `page` |
| `/admin/returns` | `q`, `status` (a return status, or `awaiting_parcel`, `to_receive`, `to_complete`), `from`, `to`, `sort` `requested` \| `pickup` \| `received` \| `amount`, `dir`, `page` |
| `/admin/sales` | `from`, `to` (`YYYY-MM-DD`, days in India; this month when left out) |
| `/admin/stock` | `q`, `state` `low` \| `sold_out` \| `waiting`, `side`, `product` (slug), `all=1` (drafts and archived too), `sort` `product` \| `stock` \| `waiting`, `dir`, `page` |
| `/admin/stock/movements` | `q` (product, colour or SKU), `reason`, `by` (a staff id), `page` |
| `/admin/customers` | `q` (name, mobile, email, order number), `kind` `account` \| `guest`, `orders`, `spent` (with `figures.view`), `last`, `newsletter` (values in src/lib/admin-customers.ts), `sort` `joined` \| `name` \| `orders` \| `spent` \| `last`, `dir`, `page` |
| `/admin/messages` | `q` (recipient or words), `channel`, `template`, `state` `sent` \| `waiting` \| `failed` \| `unsent`, `page` |
| `/admin/complaints` | `q` (reference, name, mobile, email, order number), `status` `acknowledge` \| `answer` \| `answered`, `page` |
| `/admin/history` | `person` (a staff id), `section` (`HISTORY_SECTIONS`), `from`, `to`, `page` |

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
`/api/cron/expire-orders` job (`pruneStaffSessions`), as customers' are (`deleteEndedSessions`).
