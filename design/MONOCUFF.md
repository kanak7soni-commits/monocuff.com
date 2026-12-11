# monocuff: the build spec

monocuff (monocuff.com) is an Indian online shop that sells **only men's shirts**: five shirt types
to start, **₹699 to ₹1,199** a shirt, prices in ₹ including GST. It is built on the Tenter
storefront (the Selvedge design system in `design/DESIGN.md`, the 29 boards in `design/boards/`),
reskinned and reshaped for a direct-to-consumer shirt brand. The original Tenter repository is
untouched. This file records every decision for that change. Where it and DESIGN.md disagree, this
file wins for monocuff, and DESIGN.md is updated to match.

Status of each part is in section 12. Stand-ins (names, numbers, addresses, photographs, reviews)
are listed in DESIGN.md §16 and must be replaced before launch.

---

## 1. The owner's decisions

- Men's shirts only. Three to six shirt types to start, ₹600 to ₹1,200 a shirt.
- Shirt types (categories), colours and sizes are managed by the owner in the office. A shirt size
  chart exists and is editable there.
- No logo, colours or photographs yet: monocuff gets the best brand we can design, and generated
  stand-in product images.
- Money rules: the owner did not choose. The defaults below apply, and **every number is editable
  in the office** (Settings, Policies and Delivery).

## 2. Brand

> Filled in from the brand work (`design/brand/`): concept, wordmark and mark, palette with
> contrast, the two typefaces, voice, motifs, imagery. Until then, the rules below apply.

- The store's name is written **monocuff**, in lower case, in running text as in the wordmark.
  The legal entity is a stand-in: Monocuff Clothing Private Limited.
- The reskin follows DESIGN.md §15: named colours in `src/theme/tokens.css` feed the roles;
  components keep using role variables. Two faces: the house face for headings and product names
  (never a price), the shop face for everything else, including every ₹ amount.
- The wordmark is an SVG (`src/ui/Wordmark`), `fill="currentColor"`, accessible name
  "monocuff, home" where it links home. The mark is the favicon, the app icon and the social avatar.
- DESIGN.md §3 ("What we avoid on purpose") still holds.

## 3. The shop: men only

The women/men "sides" machinery stays, pinned to **men only**; nothing can reopen women.
(Map: the sides survey; the steps below are its recommended plan.)

1. A fresh database stores `settings.sides = { women: false, men: true }`. Every both-open or
   'women' fallback in code becomes men-only (`MEN_ONLY` in `src/lib/sides.ts`).
2. `/women` and `/women/*` are ordinary unknown addresses: the ordinary 404, which is static again.
   The closed-side page and its header go.
3. **`/` is the home page** (the men home, rendered at `/`). `/men` answers 308 to `/` with the
   query kept. Collections stay at `/men/<type>` (for example `/men/oxford-shirts`), with
   `/men/new-in` and `/men/sale`.
4. The office loses the Women and Men screen (/admin/sides), its preview, the "Women is off" line,
   and every Women or Unisex choice (categories, products, menus, journal, collections, conditions).
   Schemas keep parsing stored content. New products and categories are `men` only.
5. Search, metadata, the sitemap, menus and every customer word follow the men-only path, in
   monocuff's words. `{{clothingPhrase}}` reads "men's shirts".
6. `home.women` stays as a dormant, neutral document (no women photograph or words).
7. Tests: the toggle tests go; a men-only guard remains ("no women anywhere": no
   women/woman/her/womenswear and no "women and men" in starting content or on any page).

## 4. The catalogue

### 4.1 Shirt types (categories, owner-editable)

| Category | Address |
|---|---|
| Oxford shirts | /men/oxford-shirts |
| Linen shirts | /men/linen-shirts |
| Cuban collar shirts | /men/cuban-collar-shirts |
| Formal shirts | /men/formal-shirts |
| Denim shirts | /men/denim-shirts |

Plus the standing collections New in and Sale.

### 4.2 Starting products (stand-ins; 10 products, 28 colourways)

| Product (slug) | Type | Price | Colours (name hex) | Fabric | Collar, sleeve, pocket, hem |
|---|---|---|---|---|---|
| The Oxford Shirt (the-oxford-shirt) | Oxford | ₹999 | White #F7F7F4, Sky #BFD3E6, Pink #EBC9CB, Sage #B7C4AE | Oxford cotton | button-down, full, patch, curved |
| The Striped Oxford (the-striped-oxford) | Oxford | ₹1,049 | Blue stripe #5B7FB2, Green stripe #4F7A5C | Oxford cotton | button-down, full, none, curved |
| The Linen Shirt (the-linen-shirt) | Linen | ₹1,199 | White #F5F3EE, Sand #D9CBB0, Olive #7D7B55, Sky #B9CCDD | Cotton-linen | spread, full, patch, curved |
| The Band-Collar Linen Shirt (the-band-collar-linen) | Linen | ₹1,099 | Ecru #E9E1CF, Indigo #3A4A6B | Cotton-linen | band, full, none, curved |
| The Cuban Collar Shirt (the-cuban-collar-shirt) | Cuban | ₹699 | Black #1E1E1F, Ecru #E8E0CE, Rust #A4532E, Bottle green #2F4A3A | Cotton poplin | cuban, half, none, straight |
| The Striped Cuban Shirt (the-striped-cuban) | Cuban | ₹799 | Brown stripe #7A5A3C, Blue stripe #2F5D8C | Cotton poplin | cuban, half, patch, straight |
| The Poplin Shirt (the-poplin-shirt) | Formal | ₹849 | White #FAFAF8, Light blue #CFE0EF, Grey #B9BDC2, Lilac #CFC6DE | Cotton poplin | spread, full, none, curved |
| The Pinstripe Shirt (the-pinstripe-shirt) | Formal | ₹899 | Navy pinstripe #22304D, Grey pinstripe #6C7079 | Cotton poplin | spread, full, none, curved |
| The Denim Shirt (the-denim-shirt) | Denim | ₹1,149 | Indigo #2D3E5E, Light wash #7F9BBD | Denim | button-down, full, two-flap, curved |
| The Chambray Shirt (the-chambray-shirt) | Denim | Sale ₹899, was ₹1,049 | Light blue #A9BCD3, Grey #A7A9AC | Chambray | spread, full, patch, curved |

- New in: The Linen Shirt, The Striped Cuban Shirt, The Band-Collar Linen Shirt.
- Stock: a believable spread per colour and size, with a few low ("Only 2 left in M") and one
  sold-out size so Notify me shows.
- Every colour carries the same sizes (`catalog.ts` reads sizes from the first colour).
- GST: 5% (apparel at ₹2,500 a piece or less; the existing `src/lib/gst.ts` rule). HSN 6205 20 00
  (cotton woven men's shirts); 6205 90 90 for cotton-linen.
- Details per product: composition (for example "100% cotton, 140 g per square metre"), care,
  fit line ("Regular fit. Take your usual size." / "Relaxed, boxy fit. Take your usual size, or one
  down for a closer fit."), garment measurements per size, style code, country of origin India,
  **month and year of manufacture** (Indian-made goods show manufacture, not import; Legal
  Metrology rules: manufacturer or packer name and address, country of origin, net quantity 1 N,
  MRP inclusive of all taxes, consumer care contact). No model details. Complete the look is empty
  for shirts (the section hides); You may also like carries recommendations.

### 4.3 Fabrics (kept, for shirt cloths)

Oxford cotton, Cotton poplin, Cotton-linen, Denim, Chambray: each with a page at
`/fabrics/<slug>`, a swatch image and plain words (weight, feel, where it is woven, how it ages,
care). Women's and luxury fabrics go.

### 4.4 Sizes and the size chart

- One size system for shirts: **`shirt`**, sizes **S, M, L, XL, XXL, 3XL**, with the chest in
  inches as the Indian equivalent: S (38), M (40), L (42), XL (44), XXL (46), 3XL (48).
- The owner can rename, add and reorder a product's sizes (existing office), and edit the shirt
  chart (Catalogue, Size guide). New products start with the live chart's sizes.
- The size chart document keeps one chart, `shirts`, replacing women, menCoats, menKnitwear and
  gloves. Rows (centimetres; the guide converts to inches):

| Size | Fits chest (body) | Shirt chest | Length | Shoulder | Sleeve (full) |
|---|---|---|---|---|---|
| S (38) | 91–96 | 102 | 72 | 43 | 62 |
| M (40) | 97–102 | 107 | 74 | 44.5 | 63.5 |
| L (42) | 103–108 | 112 | 76 | 46 | 65 |
| XL (44) | 109–114 | 117 | 78 | 47.5 | 65.5 |
| XXL (46) | 115–120 | 122 | 79 | 49 | 66 |
| 3XL (48) | 121–126 | 127 | 80 | 50.5 | 66.5 |

  Half sleeves are about 23 cm from the shoulder seam; products carry their own measurements.
  Stored documents under the old keys are migrated to `shirts` (no SQL migration; the document's
  JSON is rewritten by the seed and parsed with a fallback).
- "How to measure" uses the shirt technical drawing: A chest, B length, C sleeve, D shoulder.
- Care symbols cover shirts: machine wash at 30 °C, do not bleach, iron at medium heat, do not
  tumble dry (or tumble dry low), line dry in shade, do not dry clean.
- The size filter orders sizes by the live chart.

### 4.5 Images (generated stand-ins)

- Product images: generated studio flat-lays (`scripts/shirtgen/shirtgen.mjs`, from
  `scripts/shirtgen/catalogue.json`; `scripts/shirtgen/publish.mjs` checks and copies them into
  `public/images` and records their sizes in `src/data/images.json`; its README says how), 1600×2000
  JPEG, per colourway: front (main), back (alternate), collar (detail), cuff (detail), at
  `public/images/products/<slug>/<colour-slug>-<view>.jpg`; one technical drawing per product
  (`public/images/products/<slug>/flat.svg`, A chest, B length, C sleeve, D shoulder); fabric
  swatches 1200×1200 at `public/images/fabrics/<fabric-slug>.jpg`. Alt text describes the image
  ("The Oxford Shirt in sky, laid flat, seen from the front").
- Product images belong to their colour, so choosing a colour shows that colour's photographs.
- Editorial images (home, collections, journal, about): free-licence photographs (Pexels) of
  shirts and fabric, without faces where possible, graded to the palette, credited in
  `src/data/images.json`. All are stand-ins.

## 5. Money rules (defaults; all editable in the office)

| Rule | Default |
|---|---|
| Standard delivery | **Free when the goods, after any discount, come to ₹999 or more**; ₹79 below |
| Express delivery | **Off** (the switch and its fee of ₹149 stay in Settings for later) |
| Cash on delivery | Orders up to **₹3,000**; a COD fee of **₹49** |
| UPI limit | ₹1,00,000 a transaction (unchanged) |
| Returns | **15 days** from delivery; free doorstep pickup; free size exchanges (the existing exchange flow) |
| Refunds | To the original payment; for COD, to the customer's UPI ID or bank account (as the existing returns flow asks) |
| EMI | Not offered (removed from the bag, product page, checkout, payment and footer) |
| Gift wrap and gift notes | Not offered (removed from checkout, order and invoice) |
| Gift cards | Not offered (page and links removed) |
| Alterations, fittings, repairs | Not offered (pages, links and services column removed) |

- **GST on the delivery and COD fees**: charged by the seller with the goods, so part of the value
  of the supply (CGST Act s.15(2)(c)): taxed at the goods' rate, the highest GST rate among the
  order's lines (5% for shirts). Invoices show each fee with its taxable value and GST. To be
  confirmed with the owner's accountant (DESIGN.md §16).
- `src/lib/pricing.ts` stays the single source of every total: goods, discount, delivery fee, COD
  fee (only when COD is chosen), GST, total; payment choices follow the total after discount.
- The bag and checkout show the free-delivery progress line: "Add ₹150 more for free delivery."
- The new settings have defaults, so stored documents without them still parse.

## 6. Discount codes and offers (new)

**Codes** (entered by the customer):
- Percent off or a fixed amount off the goods; optional minimum goods value; optional cap on a
  percent code; first order only (no earlier placed order for the mobile number); start and end
  times; total usage limit; per-customer limit; active switch; eligible categories (none = all);
  Sale items excluded unless included.

**Offers** (applied automatically):
- "Any N for ₹X" (bundle price) and "N or more, P% off"; eligible categories; dates; active.

**Rules**
- One discount per order: the larger saving of the best eligible offer and the entered code. The
  bag says which applied, and why the other did not ("WELCOME10 saves less than Any 2 for ₹1,799").
- Bundles group the dearest eligible units first; each full group of N saves (sum − X) when
  positive.
- The saving is allocated down to units in whole paise (proportional to price, remainder to the
  dearest units) and stored per order line; GST is worked out per unit on the discounted value.
  Invoices show price, discount, taxable value and GST.
- Free delivery and the COD and UPI limits use values after the discount.
- A return refunds what was paid for the units returned (net of their discount). An exchange keeps
  the original net price.
- Usage counts from the moment an order is placed; an unpaid order that expires or is cancelled
  before payment releases its use.
- Codes are matched case-insensitively, stored upper case; wrong or expired codes get a plain
  reason ("This code ended on Sunday 3 January.").

**Office**: a Discounts section (Shop group): list with usage, new, edit, pause; owners and
managers edit, assistants view; every change in the audit log.

**Customer UI**: a code field in the bag and at checkout; a discount row in every Order summary,
the confirmation, emails and the invoice; the offer line on product pages it covers ("Any 2 for
₹1,799"); a progress line in the bag ("Add one more shirt: any 2 for ₹1,799").

**Starting data** (stand-ins): offer "Any 2 shirts for ₹1,799" (all types, Sale excluded), code
WELCOME10 (10% off a first order, up to ₹200).

## 7. Customer reviews (new)

- Verified buyers only: from Account, Orders, a delivered line, "Write a review". One review per
  product per customer; they can edit it, and an edit goes back to moderation.
- Fields: rating 1–5 (required), title (optional, 80 characters), text (required, 20–1,500
  characters), size bought (from the order), fit (runs small, true to size, runs large).
- Moderation in the office (Reviews section, Catalogue group): pending, published, rejected;
  owners and managers publish; assistants view; audit log.
- Product page: average (one decimal) and count with stars, fit summary ("Most say true to
  size"), the newest five, then more; reviewer as first name and initial, city, "Verified buyer";
  JSON-LD `aggregateRating` and `review` only when at least one is published.
- Product cards show the rating and count when a product has published reviews.
- `products.rating_tenths` and `review_count` follow publishing; cache tags expire.
- Seed: a handful of stand-in reviews on a few products (DESIGN.md §16).

## 8. Content and copy

- Every customer word is rewritten in monocuff's voice (section 2 and DESIGN.md §13 as updated):
  plain, warm, factual Indian English, British spelling, no exclamation marks. The glossary stays
  (Bag, Wishlist, Sold out, Notify me, Order summary, Sign in, "Only 2 left in M"), except
  **"Free" replaces "Complimentary"** in prose: "Free delivery on orders of ₹999 or more."
- Pages kept and rewritten: home, collections, product, fabrics, journal (three shirt guides: how
  a shirt should fit; oxford, poplin or linen; caring for cotton and linen), about (one page),
  help (contact, delivery, returns and exchanges, size guide, FAQs), track an order, legal (terms,
  privacy, cookies, accessibility, grievance redressal), 404.
- Pages and links removed: fittings, alterations, repairs, the atelier, careers, gift cards,
  gifting and Diwali bands, EMI, gift wrap, "Book a fitting", "client advisor"; "Client services"
  becomes "Customer care".
- Starting identity (stand-ins): order numbers MC-0419 (invoices MC/2026-27/0419), returns
  RT-0120; cookies and storage `monocuff_session`, `monocuff_pin`, `monocuff_staff`; office
  "monocuff office"; staff priya@, arjun@, neha@monocuff.com; care@monocuff.com,
  grievance@monocuff.com; UPI monocuff@icici; carrier Delhivery; registered office and GSTIN stay
  Maharashtra stand-ins.

## 9. Architecture and process rules (for every builder)

- Keep the architecture: pure functions in `src/lib` with unit tests; server modules in
  `src/server` (`server-only`); Server Actions in `src/app/actions`; office patterns (permissions,
  audit, optimistic versions); starting content in `store.ts`, `tokens.css` and `src/content`.
- Follow CLAUDE.md and AGENTS.md (Next.js 16: read `node_modules/next/dist/docs/` before an API you
  are unsure of; Cache Components; Suspense around request-time reads).
- Schema changes: edit `src/server/db/schema.ts`, then `npm run db:generate`; commit the migration.
- Every change ships with tests. Before each commit: `npm run typecheck`, `npm run lint`, the unit
  tests, the integration files you touched; the e2e specs you touched
  (`TEST_DATABASE_URL=postgres://tenter:tenter@127.0.0.1:5432/tenter_e2e npx playwright test
  --trace off <spec>`). A Playwright build rewrites `tsconfig.json`: `git checkout tsconfig.json`
  before committing. The whole e2e suite takes about 40 minutes.
- Commit and push to `claude/confident-pascal-ns8oxe` at every coherent checkpoint.
- Never touch the original Tenter repository (`/home/user/e-com`).

## 10. Not built (needs the owner's accounts)

- A real payment gateway (Razorpay or Cashfree): the provider interface exists
  (`src/server/payments`); only the test gateway is wired.
- SMS and WhatsApp for one-time codes and order updates (MSG91 or similar): messages go to the
  outbox (`src/server/messages`).
- A courier connection (Delhivery or Shiprocket) for live serviceability and tracking.
- Analytics and ad pixels (Meta, Google), with consent.

## 11. Stand-ins to replace before launch

Listed in DESIGN.md §16: legal name, address, GSTIN, phone numbers, emails, UPI ID, staff accounts,
grievance officer, generated product images, editorial photographs, sample reviews, sample offer
and code, carrier.

## 12. Status

| Part | Status |
|---|---|
| Copy of Tenter, Next.js 16.5.1, test fixes | Done |
| Brand (section 2) | In progress |
| Generated shirt images (4.5) | Done (scripts/shirtgen); the about page's and journal's stand-in photographs stay in public/images/editorial until section 8 |
| Men only (3), catalogue and sizes (4) | Done: 10 shirts in 28 colourways, five fabrics, the shirt chart, shirt orders for the sample customers; a men-only guard replaces the toggle tests. Page words beyond the catalogue wait for section 8 |
| Copy and content (8) | To do |
| Money rules (5) | To do |
| Discounts (6) | To do |
| Reviews (7) | To do |
| Verification and docs | To do |
