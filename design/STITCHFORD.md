# Stitchford: the build spec

Stitchford (stitchford.com) is an Indian online shop for **men's clothing**: five types of shirt to
start, **₹699 to ₹1,199** each, with T-shirts prepared as the next section (§4.6), prices in ₹
including GST. It is built on the Tenter storefront (the Selvedge design system in
`design/DESIGN.md`, the 29 boards in `design/boards/`), reskinned and reshaped for a
direct-to-consumer clothing brand. The original Tenter repository is untouched. This file records
every decision for that change. Where it and DESIGN.md disagree, this file wins for Stitchford, and
DESIGN.md is updated to match.

**The name.** The shop was built as monocuff and became Stitchford on 21 December 2026, when the
owner bought stitchford.com. Everything a customer or a member of staff reads changed with it: the
name, the wordmark, the mark and the share image (§2), the domain and the email addresses, the
stand-in company name and UPI ID, the cookies and browser storage, and order numbers, which read
SF-0419 (they read MC-0419). Migration 0014 renames a database loaded before, its trial orders
included. An order's number is fixed for good from the first real order on.
`tests/unit/former-name.test.ts` keeps the old name out of every other file; the GitHub repository
keeps its address until the owner renames it.

Status of each part is in section 12. Stand-ins (names, numbers, addresses, photographs, reviews)
are listed in DESIGN.md §16 and must be replaced before launch.

---

## 1. The owner's decisions

- Men's clothing. The shop opens with shirts: three to six shirt types, ₹600 to ₹1,200 a shirt.
- **T-shirts later** (the owner, 21 December 2026): a T-shirts section is ready and hidden, and the
  owner shows or hides it in the office (§4.6). No customer copy may say or imply that Stitchford
  sells only shirts.
- **Professional copy** (the owner, 21 December 2026): lines such as "We only make shirts" read as
  unprofessional. Every customer and office word follows the standard in `design/brand/voice.md` (§2.5).
- **The office controls everything a customer sees** (the owner, 21 December 2026): what stays fixed
  in code is listed, with the reason, in `src/server/site/README.md`.
- Shirt types (categories), colours and sizes are managed by the owner in the office. A shirt size
  chart exists and is editable there.
- No logo, colours or photographs yet: Stitchford gets the best brand we can design, and generated
  stand-in product images.
- Money rules: the owner did not choose. The defaults below apply, and **every number is editable
  in the office** (Settings, Policies and Delivery).

## 2. Brand

The package is in `design/brand/` (README there): the logo files, `palette.json`, `type.md`,
`voice.md`, `motifs.md`, `imagery.md` and the home page as built at 1440 and 390 px. DESIGN.md
describes how the build uses it. The palette, the two typefaces and the page's layout are those of
the design chosen when the shop was first built; the wordmark, the icon, the neck label and the
voice were made new for the name Stitchford.

- The store's name is written **Stitchford**, with a capital, in running text; `stitchford` only in
  addresses and technical names (stitchford.com, `stitchford_session`).
  The legal entity is a stand-in: Stitchford Clothing Private Limited.
- The reskin follows DESIGN.md §15: named colours in `src/theme/tokens.css` feed the roles;
  components keep using role variables. DESIGN.md §3 ("What we avoid on purpose") still holds.

### 2.1 Concept

**The crossing.** A ford is a crossing, and a stitch crosses from one piece of fabric to the next
and joins them. One thread crosses the whole name; in the icon an S crosses the edge between two
fabrics; and a row of the same stitches finishes the top of every page, as topstitching finishes
the edge of a garment. Nothing in it belongs to shirts alone, so it holds for T-shirts and whatever
the shop sells next. The rest is modern and plain rather than heritage: a geometric sans for
headings, a pale Oxford-grey ground that lets each colour read true, and one brand colour,
**madras green**, used the way a thread is used (an edge, a stitch, a small mark), never as a fill
behind a product. Red is kept for Sale and errors, so the brand colour never reads as a discount.

### 2.2 Wordmark and icon

- **Wordmark**: "stitchford" in lower case, drawn on Albert Sans SemiBold. One thread crosses the
  name at the height of the small letters: behind s, i, c, h, o and d, and in front as the crossbar
  of t, t and f and the arm of r. One path in one colour (`currentColor`): ink on light grounds,
  the inverse text colour on dark ones. At least 18 px tall; clear space of one x-height on every
  side. In the header it is 27 px tall from 1080 px and 21 px below; one drawing serves every size.
  The drawing is `src/theme/logo.ts` (per store, like the tokens) and `src/ui/Wordmark` draws it
  inline: inside the link home the link carries the accessible name "Stitchford, home"; elsewhere
  (footer, invoice) it is an image named "Stitchford". The drawing spells the starting wordmark
  only ("stitchford", in Settings, Store details): if staff change it, their text is set in the
  house face instead. In sentences, titles and emails the name is "Stitchford".
- **Icon**: an S in sky crossing the edge between madras green and madras green deep. Up to 48 px
  it is that alone (`logo-mark.svg`, on a 32-unit grid so the edge falls between two rows of pixels
  at 16 px); from 64 px a row of sprig stitches runs along the edge and stops either side of the S
  (`logo-mark-large.svg`); launchers that crop have their own file (`logo-mark-maskable.svg`). It is
  the favicon (`favicon.ico` at 16, 32 and 48 px, and `icon.svg`), the Apple touch icon (180 px),
  the manifest's icons (192 and 512 px, and a maskable 512 px) and the social profile picture.
  `scripts/brand/icons.mjs` renders them. It never stands beside the wordmark in one row.
- **Neck label** (`logo-label.svg`): the name in ink on sky, madras-green stitches running up to it
  from both sides. For the label maker and for packaging.
- **Share image**: 1200 × 630, the stitched edge, the wordmark and "Menswear, made in India" on the
  page ground; the share image of every page without a photograph of its own (`src/lib/metadata.ts`).
- **Why these.** Routes built on a button, a seam and a set of initials were drawn too, and judged at
  the sizes customers meet them (a 27 px header, a 16 px tab, a round profile picture). A button says
  shirts and nothing else, and a seam reads as a crack at small sizes. The crossing reads as the name
  first, holds one drawing from 18 px to a shop sign, and gives the page its stitches.

### 2.3 Palette

Named colours (`src/theme/tokens.css`, layer 1, named as in `palette.json`; the office's
Settings, Appearance lists them by these names) and the roles they fill. Contrast is WCAG 2.2,
truncated to two decimals; tests/unit/theme.test.ts and the office check the pairs of DESIGN.md
§4.3.

| Named colour | Hex | Roles | Contrast |
|---|---|---|---|
| oxford | #EEF0EE | `--ground` (the page; `store.themeColor`) | ink 15.69, graphite 7.16, madras green 6.52, bengal red 6.42, pencil 3.5 |
| poplin | #FBFCFB | `--surface` (panels, drawers, fields) | ink 17.48, graphite 7.97, madras green 7.27, bengal red 7.15, pencil 3.9 |
| oxford deep | #E1E5E2 | `--surface-sunk` (behind images; the backdrop of product images) | ink 14.13, graphite 6.44 |
| sky | #D9E5F0 | `--tag` (the neck label, the price ticket); the S of the icon | ink 14.05, graphite 6.41 |
| rule | #D0D6D2 | `--hairline` (decorative only) | 1.28 on oxford |
| pencil | #78817C | `--line` (edges of fields, sizes and swatches) | 3.5 on oxford, 3.9 on poplin |
| ink | #121816 | `--ink`, `--focus`; filled buttons; the scrim and shadows | poplin on ink 17.48 |
| graphite | #48514D | `--ink-muted` | above |
| madras green | #1A6047 | `--thread` (the stitched edge), `--thread-text`, `--positive`, `--chalk` (the underlined word); the icon's upper half | 6.52 on oxford, 7.27 on poplin |
| bengal red | #A3261F | `--sale`, `--negative` | 6.42 on oxford, 7.15 on poplin, 5.75 on sky |
| marker paper | #F3F5F2 | `--pattern-paper` (illustrations only, never behind text) | 1.04 on oxford |
| madras green deep | #0D3226 | `--inverse` (footer, dark bands; the primary button's hover); the icon's lower half | poplin 13.6 |
| sprig | #86C8A6 | `--inverse-thread`, `--focus-inverse`, `--chalk-inverse`; the large icon's stitches | 7.21 on madras green deep |
| inv text, inv body, inv muted, inv small | #F6F8F6, #D5E2DA, #B4CBBF, #9DB7AA | text on the inverse ground | 13.1, 10.47, 8.14, 6.51 |
| inv line, inv hairline | #6F9583, #2C5544 | edges and hairlines on the inverse ground | 4.19, 1.65 (decorative) |

`palette.json` also names **madras green sunk** (#09271D), a recessed panel on the inverse ground;
nothing in the shop uses one yet, so it is not a token.

### 2.4 Type

- **House: Albert Sans** (variable, roman and italic), headings, product names and editorial
  text, never an amount. 600 for display, h1, h2 and the product page's name; 500 for h3 and
  product names on cards and lines; 400 for editorial text and the italic fabric line under a
  name ("in Oxford cotton"). Falls back to the system sans.
- **Shop: Schibsted Grotesk** (unchanged; `latin` and `latin-ext`, which carries ₹): navigation,
  body text below 20 px, forms, buttons and **every amount**.
- Scale (desktop / phone px, fluid between 390 and 1440 px; `tokens.css`): display 80 / 44,
  h1 56 / 34, product name 44 / 30, h2 36 / 28, h3 26 / 21, card name 19 / 16, card fabric line
  15 / 13, editorial 20 / 18. Tracking from -0.025em (display) to -0.005em (card names).
- Sentence case everywhere; capitals only on neck labels (shop face, 500, 11 px, 0.09em).
- Settings, Appearance still offers the four serifs of the Reskin board after Albert Sans.

### 2.5 Voice

**Professional menswear retail** (`design/brand/voice.md`, which holds the standard, the preferred
terms, the lengths, the approved lines and before-and-after examples). Stitchford writes like an
established clothing company: clear, confident, courteous and brief, in British-Indian English and
complete sentences. The product or the benefit comes first, then facts a buyer can check. Say what
the shop offers, never what it leaves out: no "we only make", "nothing else" or "nothing in between".
No jokes, slogans, asides, poetic remarks, odd yardsticks or mill talk in selling copy, no
contractions, no exclamation marks, emoji, slang or hype words (elevate, curated, timeless, premium,
must-have, steal, hurry).

Words that apply to every order say "item", "product", "style" or "order"; "shirt" is for shirts, so
a new product type never makes a page untrue. The material is always **fabric**, never cloth.
**Free** is the word for anything without a charge, in price cells and prose; "complimentary" is not
used. An offer is stated once, with its condition, never as a countdown.

The first voice (the assistant in a good shirt shop) was replaced on 21 December 2026, when the owner
found it unprofessional.

### 2.6 Motifs

Each detail of the design system keeps its component and its rules (`motifs.md`; DESIGN.md §7):

| Detail | Stitchford |
|---|---|
| Signature edge | **The stitched edge**: a 5 px band, 1 px of ink over a row of madras-green stitches (12 px on, 6 px off; sprig on dark grounds); it is sewn along the bag drawer's edge from left to right when something is added |
| Fact label | **The neck label**: sky twill, ink capitals (New season, Low stock, Sale, Made in India) |
| Hand mark | **The underlined word**: a row of stitches under one word of an editorial headline, passing behind the tail of a letter that hangs below the line |
| Working paper | **Marker paper**: a 1 cm dot grid, for drawings and empty states, never behind text |
| Measure | **The tape**, in the size guide's chest measurements and a collection's progress |
| Price ticket | Sky, clipped corners, for price changes in the bag |
| Inverse band | Three facts on madras green deep (home and about) |

The green thread is meant to be on the clothes too: the neck label's stitches, one short row inside
the hem and, on shirts, the cuff button. Until production does it, no customer copy mentions it.

### 2.7 Imagery

- **4:5 portrait**, masters 1600 × 2000 px; product cards, the gallery and the bag's and
  wishlist's thumbnails are 4:5 frames.
- Studio flat-lays on seamless oxford-deep paper (#E1E5E2), soft light from the upper left, a
  soft contact shadow; never white, never the page ground, never the brand green behind a shirt.
- Every shirt at one scale, collar top at about 10% of the frame and hem at about 90%. Colour
  accuracy over mood: each colourway matches its swatch.
- Until photography: the generated flat-lays of §4.5; captions say a frame is an illustration.
- **The home page's photograph** shows one person wearing the clothes well: waist up, relaxed, plain
  pale wall, natural light, the shirt the largest area of colour in the frame. Until it shows a
  Stitchford garment its caption names no product and links to none, as goods must match how they are
  advertised (E-Commerce Rules 2020, rule 7(3)).
- Alt text says what is in the frame ("The Oxford Shirt in sky, laid flat, seen from the front").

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
   Stitchford's words. `{{clothingPhrase}}` reads "men's clothing".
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
  fit line ("Regular fit. We recommend your usual size." / "Relaxed, boxy fit. We recommend your usual
  size, or one size down for a closer fit."), garment measurements per size, style code, country of origin India,
  **month and year of manufacture** (Indian-made goods show manufacture, not import; Legal
  Metrology rules: manufacturer or packer name and address, country of origin, net quantity 1 N,
  MRP inclusive of all taxes, consumer care contact). No model details. Complete the look is empty
  for shirts (the section hides); You may also like carries recommendations.

### 4.3 Fabrics (kept, for shirt fabrics)

Oxford cotton, Cotton poplin, Cotton-linen, Denim, Chambray: each with a page at
`/fabrics/<slug>`, a swatch image and plain words (weight, feel, where it is woven, how it ages,
care). A fabric's page gives the number of products made in it and shows them twelve at a time with
Load more, as a collection does. Women's and luxury fabrics go.

### 4.4 Sizes and the size chart

- One size system for shirts: **`shirt`**, sizes **S, M, L, XL, XXL, 3XL**, with the chest in
  inches as the Indian equivalent: S (38), M (40), L (42), XL (44), XXL (46), 3XL (48).
- The owner can rename, add and reorder a product's sizes (existing office), and edit the shirt
  chart (Catalogue, Size guide). New products start with the live chart's sizes.
- The size chart document starts with the chart `shirts`, replacing women, menCoats, menKnitwear and
  gloves, and one for T-shirts (4.6); the owner adds others in the office. The shirt chart's rows
  (centimetres; the guide converts to inches):

| Size | Fits chest (body) | Shirt chest | Length | Shoulder | Sleeve (full) |
|---|---|---|---|---|---|
| S (38) | 93–97 | 102 | 72 | 43 | 62 |
| M (40) | 98–102 | 107 | 74 | 44.5 | 63.5 |
| L (42) | 103–107 | 112 | 76 | 46 | 65 |
| XL (44) | 108–112 | 117 | 78 | 47.5 | 65.5 |
| XXL (46) | 113–117 | 122 | 79 | 49 | 66 |
| 3XL (48) | 118–122 | 127 | 80 | 50.5 | 66.5 |

  The chest each size fits steps 5 cm, as the shirt's own chest does, so a shirt gives the same
  room in every size: a regular fit is 5 to 9 cm bigger than the chest it fits, a Cuban collar
  shirt 9 to 13 cm (the size guide, the fit guide and every product's note in the size guide
  drawer say so; `tests/unit/size-room.test.ts` checks it). In inches each size reads apart from
  the next (36½–38, 38½–40, up to 46½–48), and the chest a size is named for is the top of its
  range. Half sleeves are about 23 cm from the shoulder seam; products carry their own
  measurements.
  Stored documents under the old keys are migrated to `shirts` (no SQL migration; the document's
  JSON is rewritten by the seed and parsed with a fallback).
- "How to measure" uses the shirt technical drawing: A chest, B length, C sleeve, D shoulder.
- Care symbols cover shirts: machine wash at 30 °C, do not bleach, iron at medium heat, do not
  tumble dry (or tumble dry low), line dry in shade, do not dry clean.
- The size filter orders sizes by the live chart, and says which chest they fit in inches ("Sizes S to
  3XL fit a chest of 36½ to 48 in."), as the guide does.
- **The size finder** starts from the customer's usual size: one smaller for a closer fit, one larger for a
  relaxed fit. A product whose fit is described as relaxed, loose, oversized or boxy is a relaxed fit in the
  usual size already. When the right size is sold out it offers the one beside it and says how it fits, never
  one smaller than the customer wears; with none near enough it names the right size and leads to Notify me.
- A product's size guide note is written in centimetres and converted while the guide shows inches.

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
  `src/data/images.json`. All are stand-ins. Four to start (`scripts/images/manifest.json`; the
  grade is `scripts/images/grade.mjs`, with sharp): `editorial/folded-shirts-on-shelves.jpg`
  (About, "Our range"; Magda Ehlers), `editorial/fastening-a-shirt-cuff.jpg` (the fit guide;
  Caleb Oquendo), `editorial/linen-shirts-on-wooden-hangers.jpg` (the care guide; Pew Nguyen) and
  `editorial/shirting-button-and-buttonhole.jpg` (the fabric guide; Marek Ruczaj). Each carries its
  alt text, photographer, source page and licence; its caption ends "Photograph by …", and
  /credits lists them all.
- Drawings (the store's own, never captioned as illustrations): the shirt with the tape across A for
  the help page's How to measure (`public/images/drawings/measuring-a-shirt.svg`), drawn by
  `src/lib/drawings` in tokens.css's colours and written by `scripts/drawings/write.ts`; the home
  band's lay plan (`src/ui/LayPlan`) and the 404's collar pieces (`src/ui/NotFoundBody`) are drawn on
  the page.

### 4.6 Sections shown or hidden, and T-shirts

**One switch per category.** Catalogue, Categories lists every category with **Show** or **Hide**
beside it (managers and owners), and the same switch is on the category's own page. Before
anything changes, a dialog says what will: the page, the menu links and the products by name. Showing
a category names its menu links only when customers find one; otherwise the message says where to add
one, or that its link is hidden. A collection's own screen in the office says the same at any time.
Several products moved out of a hidden category at once are treated as
one is: customers waiting for a size in stock are notified.

**Hidden means hidden.** A product is on sale while it is published, its side is open **and its
category is shown**. Hiding a category takes off the shop, at once:

- its page (404) and its links in the menu, the phone menu, the footer, Shop by category, search
  and the sitemap;
- its products: their pages (404), cards, New in, Sale, search, a look or a story that picks them,
  and Notify me; a fabric used by nothing else goes with them;
- page parts marked "Show only while this category is on the shop" (the size guide's chart).

Nothing is deleted: showing it again brings everything back as it was, and customers waiting for a
size that is in stock are notified then. A bag or wishlist keeps the item, marked no longer
available, as it does one whose product is archived or made a draft again. Orders, returns, exchanges
and invoices carry on. Prices are recorded as offered only while a product is on sale (§5, Sale
prices), so a price set while its category was hidden can never become a "was" price. To take a
category's page off and keep its products on sale, move them to another category.

**T-shirts** is the first section prepared this way: complete, and hidden until the owner sells them.

- Category T-shirts (`/men/t-shirts`), after the shirt categories, `hidden` from the start; its
  menu and footer links and its collection introduction are ready.
- Size system **`t-shirt`**: S to 3XL with the chest in inches as the Indian size, as shirts have; its
  own chart, `tShirts` (Catalogue, Size guide), its own drawing (A chest, B length, C sleeve,
  D shoulder) and the size finder. Rows (centimetres):

| Size | Fits chest (body) | T-shirt chest | Length | Shoulder | Sleeve |
|---|---|---|---|---|---|
| S (38) | 93–97 | 102 | 69 | 44.5 | 20 |
| M (40) | 98–102 | 107 | 71 | 46 | 21 |
| L (42) | 103–107 | 112 | 73 | 47.5 | 22 |
| XL (44) | 108–112 | 117 | 75 | 49 | 23 |
| XXL (46) | 113–117 | 122 | 77 | 50.5 | 23.5 |
| 3XL (48) | 118–122 | 127 | 78 | 52 | 24 |

- Starting products (stand-ins, published inside the hidden category, so that one press shows a
  finished section):

| Product (slug) | Price | Colours (name hex) | Fabric | Fit |
|---|---|---|---|---|
| The Crew Neck T-Shirt (the-crew-neck-t-shirt) | ₹599 | White #F7F7F4, Black #1E1E1F, Navy #27324A, Sage #B7C4AE | Cotton jersey, 180 g per square metre | Regular |
| The Heavyweight T-Shirt (the-heavyweight-t-shirt) | ₹799 | Ecru #E9E1CF, Charcoal #3F4245, Bottle green #2F4A3A | Cotton jersey, 240 g per square metre | Relaxed |
| The Striped T-Shirt (the-striped-t-shirt) | ₹699 | Navy stripe #27324A, Green stripe #4F7A5C | Cotton jersey, 180 g per square metre | Regular |

- Fabric Cotton jersey (`/fabrics/cotton-jersey`), hidden with them. HSN 6109 10 00 (T-shirts,
  knitted, of cotton); GST as for shirts. Generic name "Men’s T-shirt".
- "T-shirt" keeps its capital T everywhere, inside sentences too.
- Search finds them by "t shirt", "tshirt" and "tee" as well as "T-shirt", and only them.
- While a category is hidden, the office says of its published products that they are not in the shop, and
  why: in the list of products, on the product's page and where a price is changed.
- Offers and codes name their categories (§6): "Any 2 shirts for ₹1,799" covers the five shirt
  categories and not T-shirts.
- The rest of the site already says "item", "product" or "order" where the words cover the whole
  range (§2.5), so nothing on it becomes untrue on the day they are shown.

### 4.7 Signing in

- A 6-digit one-time code, sent by SMS to a mobile number or by email to an email address. The
  boards' email address and password are gone: no screen let a customer choose a password.
- The mobile number comes first, with "Use your email address instead" below it. While emails are
  sent and SMS is not (§10), the email address comes first and SMS is not mentioned.
- "Create an account" on an order's confirmation opens the sign-in page with the order's mobile number
  filled in, or its email address while only emails are sent. It is handed over in the browser's memory, never
  in the page's address. An order with nowhere a code could be sent does not offer an account.
- A confirmed code proves that the number or address is the customer's: it opens the account that
  number or address signs in to, or creates one, and brings along the orders placed as a guest in
  the same browser with it. What was only typed signs no one in: an email address in the account's
  details is where confirmations go, and a mobile number given at checkout stays with the order. Nor
  does it subscribe an address that has unsubscribed (§13.7), or show whether that address receives the
  newsletter, unless it joined from this account.
- An account without a name, an email address or a saved address takes them from the latest order that joins
  it on signing in. That email address only receives messages until a code confirms it, and is left out when
  another account has it. What the account has already is never changed.
- An order placed without signing in, in another browser, is added in the account with its order number, when
  its mobile number or email address is one that signs the customer in. Every refusal reads the same, and
  tries are limited as in Track an order.
- A customer without orders, whose number or address is on orders of another account, is told that they are
  there and how that account signs in; while no code can be sent to it, to contact customer care.
- A code works for 10 minutes, for five guesses, and only in the browser that asked for it: any code that
  browser asked for will do, and signing in ends every code sent to that number or address. What somebody
  else asks for or guesses is therefore never counted against its owner's browser.
- Codes sent to one number or address: from one browser one every 30 seconds and five an hour, from one
  network address six an hour and twelve a day, from everywhere twelve an hour and forty a day. To any
  number or address: ten an hour from one browser, thirty from one network address.
- The number or address that signs in is named at the top of the account ("Signed in as +91 98200 41873"),
  where the Account board shows an email address, and in the account's details. Customer care changes it.

## 5. Money rules (defaults; all editable in the office)

| Rule | Default |
|---|---|
| Standard delivery | **Free when the goods, after any discount, come to ₹999 or more**; ₹79 below |
| Express delivery | **Off** (the switch and its fee of ₹149 stay in Settings for later) |
| Cash on delivery | Orders up to **₹3,000**; a COD fee of **₹49** |
| UPI limit | ₹1,00,000 a transaction (unchanged) |
| Returns | **15 days** from delivery; free doorstep pickup, or, when the owner chooses it, the customer sends the parcel by tracked courier; free size exchanges; no return fee. The way an item comes back, the window, the fee, exchanges, the reasons and the rule for Sale items are settings (§13.6), and an order keeps what it was placed with |
| Refunds | To the original payment; for an order paid in cash, to the UPI ID or bank account the customer enters with the return, or later in the account until the refund is paid, or gives by phone (§13.6). While cash on delivery is the only way to pay, the product, returns and FAQs pages promise the refund to such an account, not to the original payment method |
| EMI | Not offered (removed from the bag, product page, checkout, payment and footer) |
| Gift wrap and gift notes | Not offered (removed from checkout, order and invoice) |
| Gift cards | Not offered (page and links removed) |
| Alterations, fittings, repairs | Not offered (pages, links and services column removed) |

- **Sale prices**: the "was" price beside a sale price is worked out, never typed: the lowest price
  the shirt was offered at in the 30 days before the reduction began, or since it was first offered
  when that is less (E-Commerce Rules 2020, rule 4(13), added by the amendment of 2026, in force from
  1 January 2027). `src/lib/prior-price.ts` is the rule; `src/server/price-history.ts` keeps the
  record of every price a shirt was offered at (`product_prices`) and is the only code that changes a
  price or a shirt's place in the shop, so the record cannot miss one.
  - A sale price below every price of those 30 days shows "was" and the lowest of them, and puts the
    shirt in Sale. Any other sale price shows alone: no "was" price, no Sale label, no place in Sale
    (a regular price raised just before a cut, a sale price raised during a sale, a new shirt's first
    price, a shirt away from the shop for 30 days).
  - Each change of the price customers pay is judged afresh: a second cut reads "was" and the first
    sale price. A reduction keeps its "was" price as the days pass, and when the shirt leaves the shop
    and comes back within 30 days at the same price.
  - The regular price staff type is the MRP the product page declares (Legal Metrology). It is never
    shown as "was".
  - The office says what customers will see before a price is saved, and lists every price a shirt was
    offered at (Prices in the shop). The terms and the Sale page say what "was" means.
  - The percentage off may stand beside a sale price (Settings, Policies, Sale prices; off to start
    with): worked out from that "was" price, rounded down to a whole percent, and left out below 1%.
- **GST on the delivery and COD fees**: charged by the seller with the goods, so part of the value
  of the supply (CGST Act s.15(2)(c)): taxed at the goods' rate, the highest GST rate among the
  order's lines (5% for shirts). Invoices show each fee with its taxable value and GST. To be
  confirmed with the owner's accountant (DESIGN.md §17).
- `src/lib/pricing.ts` stays the single source of every total: goods, discount, delivery fee, COD
  fee (only when COD is chosen), GST, total; payment choices follow the total after discount.
- The bag and checkout show the free-delivery progress line: "Add ₹150 more for free delivery." The
  amount counts what a running discount takes off the item added, so it always brings free delivery.
- The new settings have defaults, so stored documents without them still parse.
- An order keeps its fees, the GST inside each and its total from the moment it is placed: a fee
  changed later applies to new orders only. The payment asks for the order's total. Choosing cash on
  delivery at checkout (which replaces an unpaid order) adds its fee; paying online drops it.
- A return refunds what was paid for the units returned, less the return fee when there is one; the
  delivery and COD fees are not refunded. When the reason is the shop's fault (an item faulty, not as
  described, not what was ordered, or late), nothing is deducted and those fees are refunded too, as
  the help page and the terms promise: the return page says so for those reasons, and the office's
  refund includes the fees, ticked to start with. A return never refunds more than is left of what was
  received for its order (less cash was collected at the door, or some of it is refunded already), and no
  page or message promises more; the return page says so when that is what limits it. An order cancelled
  before dispatch is refunded everything taken, fees included. Size exchanges stay free.
- Dispatch: standard orders leave the next working day; the cut-off hour belongs to express, whose
  orders leave the same day when placed before it, and applies only while express is on. While
  express is off, no page, fact menu or message offers or promises express or next-day delivery,
  and the server refuses an express order.
- **GST invoices.** An order takes the next invoice number of the financial year when it is marked as
  packed (a sale handed over at a stall: when it is placed), and a replacement has none. Moved back or
  changed before it is dispatched, it keeps the number and date, and the invoice follows the change. Once
  it has gone with a parcel it stays as the customer received it, even when the parcel comes back. A
  refund on an invoiced order issues a credit note, in a series of its own (CN), dated the day it is
  paid; from then on the order's items and state can no longer be changed. Invoices and credit notes
  keep the prefix, PAN, signatory and note of their day. For the owner's accountant to confirm (§11).
- **The GST rates on clothing** are settings with the day they began. New rates can be entered ahead
  of time with the day they begin; an order keeps the rates it was placed with.
- Owners and managers change the money rules and the delivery terms (Settings, Policies and Settings,
  Delivery; the `settings.policies` permission); assistants see them; every change is in the audit log
  with its versions. What the shop has taken (the Overview's amounts, Sales figures, what a customer has
  spent) is for owners and managers (`figures.view`).

## 6. Discount codes and offers (new)

**Codes** (entered by the customer):
- First order only (no earlier placed order for the mobile number); total usage limit; per-customer
  limit.
- **Shown in the shop** (off to start with): the code is then listed on the pages of the products it
  covers, and under the code field in the bag and at checkout with an Apply button, only for customers
  whose account, dates and payment method allow it. One whose minimum order value is not reached yet stays
  listed, as its words state the minimum.

**Offers** (applied automatically).

**Both**
- Types: a percentage off, with an optional cap; an amount off the goods; "Any N for ₹X" (bundle price);
  "N or more, P% off"; "Buy N, get M free"; free standard delivery.
- An optional minimum goods value; start and end times; an active switch; Sale items excluded unless
  included.
- **What it covers:** all items, chosen categories, one hand-picked collection, or chosen products. A
  category or collection that a discount covers cannot be removed until the discount is changed.
- **What the items are called** follows what is covered (the category's or the collection's name,
  "shirts", "items", or "eligible items" for a selection) until the owner types a word.
- **Online payment only:** the label says so, checkout takes the discount off for cash on delivery with a
  sentence, and an unpaid order moved to cash on delivery is priced again without it.
- **Its end and its limit for each customer are told**, as the terms promise, wherever a discount is told
  before it is used: under it on the product page and among the codes in the bag, and once a code is
  entered and applies, after what it gives ("10% off your first order, up to ₹200. Valid until Saturday
  26 December. One use per customer."). An end within a day
  says its time. While an offer applies, its end is under the total; the lines that say what more in the bag
  would bring, free delivery included, end with it ("Add ₹100 more for free delivery. Offer valid until
  Friday 25 December."). Messages, the order and the invoice keep the short label.

**Rules**
- One discount per order: the larger saving of the best eligible offer and the entered code, being what
  the customer pays less in all, any change to the delivery fee counted. The bag says which applied, and
  why the other did not ("Any 2 shirts for ₹1,799 saves you more, so WELCOME10 was not used.").
- Bundles group the dearest eligible units first; each full group of N saves (sum − X) when
  positive.
- Buy N, get M free groups them the same way: the M lowest priced of each full group of N + M are free, and
  the saving is shared across the group.
- Free delivery makes standard delivery free, never express, and is worth the fee it saves. Papers show
  the delivery as Free, with no discount.
- The saving is allocated down to units in whole paise (proportional to price, remainder to the
  dearest units) and stored per order line; GST is worked out per unit on the discounted value.
  Invoices show price, discount, taxable value and GST.
- Free delivery and the COD and UPI limits use values after the discount.
- A return refunds what was paid for the units returned (net of their discount). An exchange keeps
  the original net price.
- Usage counts from the moment an order is placed; an unpaid order that expires or is cancelled
  before payment releases its use.
- Codes are matched case-insensitively, stored upper case; wrong or expired codes get a plain
  reason ("This code expired on Sunday 3 January.").

**Office**: a Discounts section (Shop group): list with usage, new, edit, pause; owners and
managers edit, assistants view; every change in the audit log.

**Customer UI**: a code field in the bag and at checkout; a discount row in every Order summary,
the confirmation, emails and the invoice; the offer line on product pages it covers ("Any 2 for
₹1,799"); a progress line in the bag ("Add one more shirt: any 2 for ₹1,799").

**Starting data** (stand-ins): offer "Any 2 shirts for ₹1,799" (all types, Sale excluded), code
WELCOME10 (10% off a first order, up to ₹200).

## 7. Customer reviews (new)

- Verified buyers only: from Account, Orders, a delivered line, "Write a review". One review per
  product per customer; they can edit it, and an edit goes back to moderation. A review sent again unchanged
  is told where it stands; one can be changed or removed after the product has left the shop.
  "Remove review" asks first, in place, as deleting an address does: the words cannot be brought back.
- Fields: rating 1–5 (required), title (optional, 80 characters), text (required, 20–1,500
  characters), size bought (from the order), fit (runs small, true to size, runs large).
- Moderation in the office (Reviews section, Catalogue group): pending, published, rejected;
  owners and managers publish; assistants view; audit log.
- Product page: average (one decimal) and count with stars, fit summary ("Most say true to
  size"), the newest five, then more; reviewer as first name and initial, city, "Verified buyer";
  JSON-LD `aggregateRating` and `review` only when at least one is published.
- Product cards show the rating and count when a product has published reviews.
- `products.rating_tenths` and `review_count` follow publishing; cache tags expire.
- A review is not published only when it breaks the guidelines on the terms page (personal
  information, offensive language, advertising or links, not about the item) or its customer asks;
  the customer is told which in their account. A low rating is never a reason.
- Seed: three reviews by the sample customer, two published and one to check, on a developer's
  computer only. A public shop never starts with a review: each one comes from a customer who
  bought the item (E-Commerce Rules 2020).

## 8. Content and copy

- Every customer and office word follows the professional standard of section 2.5
  (`design/brand/voice.md`; glossary in DESIGN.md §13). Bag, Wishlist, Sold out, Notify me, Order
  summary, Sign in and "Only 2 left in M" stay, and **"Free" replaces "Complimentary"** in prose:
  "Free delivery on orders of ₹999 or more."
- Pages kept and rewritten: home, collections, product, fabrics, journal (three shirt guides: how
  a shirt should fit; oxford, poplin or linen; caring for cotton and linen), about (one page),
  help (contact, delivery, returns and exchanges, size guide, FAQs), track an order, legal (terms,
  privacy, cookies, accessibility, grievance redressal), 404.
- Pages and links removed: fittings, alterations, repairs, the atelier, careers, gift cards,
  gifting and Diwali bands, EMI, gift wrap, "Book a fitting", "client advisor"; "Client services"
  becomes "Customer care".
- Starting identity (stand-ins): order numbers SF-0419 (invoices SF/2026-27/0419), returns
  RT-0120; cookies and storage `stitchford_session`, `stitchford_pin`, `stitchford_staff`; office
  "Stitchford office"; staff priya@, arjun@, neha@stitchford.com; care@stitchford.com,
  grievance@stitchford.com; UPI stitchford@icici; carrier Delhivery; registered office and GSTIN stay
  Maharashtra stand-ins.

## 9. Architecture and process rules (for every builder)

- Keep the architecture: pure functions in `src/lib` with unit tests; server modules in
  `src/server` (`server-only`); Server Actions in `src/app/actions`; office patterns (permissions,
  audit, optimistic versions); starting content in `store.ts`, `tokens.css` and `src/content`. What
  nobody has changed in the office follows it at every deployment (`src/server/site/follow.ts`).
- Follow CLAUDE.md and AGENTS.md (Next.js 16: read `node_modules/next/dist/docs/` before an API you
  are unsure of; Cache Components; Suspense around request-time reads).
- Schema changes: edit `src/server/db/schema.ts`, then `npm run db:generate`; commit the migration.
- Every change ships with tests. Before each commit: `npm run typecheck`, `npm run lint`, the unit
  tests, the integration files you touched; the e2e specs you touched
  (`TEST_DATABASE_URL=postgres://tenter:tenter@127.0.0.1:5432/tenter_e2e npx playwright test
  --trace off <spec>`). A Playwright build rewrites `tsconfig.json`: `git checkout tsconfig.json`
  before committing. The whole e2e suite takes about 40 minutes.
- Commit and push to the working branch at every coherent checkpoint.
- Never touch the original Tenter repository (`/home/user/e-com`).

## 10. Not built (needs the owner's accounts)

- A real payment gateway (Razorpay or Cashfree): the provider interface exists
  (`src/server/payments`); only the test gateway is wired.
- SMS and WhatsApp for one-time codes and order updates (MSG91 or similar): India's operators carry an
  SMS only from a sender, and in words, registered with them (DLT), and WhatsApp only templates it has
  approved, so both need registrations in the store's own name. Until then these messages are kept in
  the office (Messages) and customers sign in with a code by email (§4.7). Emails are sent once a
  Resend account is connected (README, "Send emails"). From then on no page promises what does not
  come: checkout and the account offer no updates on WhatsApp, Notify me asks for an email address, the
  delivery code is in the email, and each confirmation names only the ways that reach the customer
  (`src/server/senders/updates.ts`, and `src/server/customer-reach.ts`, which also knows an order
  without an email address). A Notify me request left with a mobile number earlier waits for SMS
  and is answered then. Before that the shop is being tried out, and speaks of them all.
- A provider's limit of messages a second slows the sending down and never ends it; sign-in codes go
  first; an email that failed is tried again within minutes (`src/server/send-messages.ts`).
- A courier connection (Delhivery or Shiprocket) for live serviceability and tracking.
- Analytics and ad pixels (Meta, Google), with consent.

## 11. Stand-ins to replace before launch

Listed in DESIGN.md §16: legal name, address, GSTIN, phone numbers, emails, UPI ID, staff accounts,
grievance officer, who makes the shirts, the size chart's figures, generated product images,
editorial photographs, sample reviews, sample offer and code, carrier.

- **The legal pages need the owner's lawyer before launch.** Terms of sale, privacy, cookies,
  accessibility and grievance redressal were written against the Consumer Protection (E-Commerce)
  Rules 2020, the Digital Personal Data Protection Act 2023 and its Rules of 2025, and the Legal
  Metrology (Packaged Commodities) Rules 2011, but are not legal advice. Before launch the lawyer
  confirms them with the real company, address, GSTIN and Grievance Officer in place, and checks the
  retention periods, the governing courts (Mumbai, from the stand-in registered office) and the
  refund for an order delivered late (the terms promise it, delivery included; the return page
  offers "Delivery arrived late" on every order, and its refund includes the fees). Still to do with
  the lawyer:
  - The payment partner: the terms name it, with its contact details and its charge-back route,
    once a gateway is connected (§10; E-Commerce Rules 2020, rule 7(1)(c)).
  - The E-Commerce Rules' amendment of 2026, in force from 1 January 2027. Done: a reduced price
    shows the lowest price of the 30 days before the reduction (§5, Sale prices), and the grievance
    page sends a copy of a complaint as recorded and says how to follow one by its reference
    number. Not done: the yearly self-audit for dark patterns, with its certificate displayed;
    joining the National Consumer Helpline's convergence. The legal pages cite the Rules of 2020 only.
  - The DPDP Rules' notice duties, from May 2027: the privacy policy offers itself in Hindi or any
    other language listed in the Eighth Schedule on request (the translations are to be made), and says
    the Data Protection Board accepts complaints online through its portal and app (the lawyer
    confirms the address to give).
  - How long personal data is kept: a daily job deletes it when the policy's table says (§13.7), by the
    periods in `src/lib/retention.ts`; a period changed on the page in the office is changed there too.
    The policy names none for three things that go sooner: Notify me requests (90 days after the answer),
    sign-in codes (a day after they expire) and a guest's bag and wishlist (with the browser's session,
    90 days after it began). The lawyer says whether it should, and whether rule 8(3) of the Rules of
    2025 (from May 2027: personal data, traffic data and logs are kept for at least a year after they are
    processed) asks for these, and for the data of a customer who is erased, to be kept longer. A return
    keeps, with its order, its items, reasons, amounts and the account a refund was paid to, and History
    keeps who did what to it and when, without what was written or the parcels' numbers. No job deletes
    orders and invoices after their eight years yet.
  - Who makes the shirts: every product page declares the seller as "Manufactured and marketed
    by" at its registered office. If a contract maker makes them, enter its name and address in
    Settings, Contact and legal, Manufacturer: the pages then name it (Legal Metrology rule 6), and the
    terms' "We manufacture the clothing offered on this website" follows.
- **The editorial photographs are stand-ins.** The four free-licence Pexels photographs (§4.5) show
  shirts and fabric by other makers (the fit guide's has a double cuff Stitchford does not make); they
  are credited, name no product, and are replaced by photographs of Stitchford's own shirts before
  launch. When every product has its own photographs, take the sentence about illustrations out of
  the terms (`/legal/terms`) and correct the one on the Credits page (`/credits`) too.
- **For the owner's accountant:** the day a GST invoice is dated (when the order is packed); GST on the
  delivery and cash on delivery fees at the goods' rate; GST on a pack by the value of one piece; and the
  credit notes (§5): one for every refund on an invoiced order, a refund without a return included, and
  for the whole of what is left when an order is cancelled after it was packed.
- **The next invoice number.** Trial orders take invoice numbers too. Clear the sample data (Settings,
  Store details) and check the next number (Settings, Contact and legal) before the first real sale. It may
  be any number above the last one used this financial year, and is changed only as the page showed it: an
  invoice issued meanwhile, a colleague's change or a new financial year asks for the latest version.
- **Promises kept by hand** (no office screen does them yet):
  - the return of an item received in an exchange, within the window from the original delivery. The help
    page asks the customer to call or message customer care; staff refund it on the order and correct the
    stock;
  - the messages customers send by email and on WhatsApp are in customer care's mailbox and phone, not in the
    shop: set both to delete them after two years, as the privacy policy says.
- **Words written as plain words, not facts:** the catalogue's facts the journal's fabric guide
  repeats (the weights and the 55 to 45 blend); change them with the range. The room a shirt gives
  (5 to 9 cm, a Cuban collar shirt 9 to 13 cm, in every size) in the help page's size guide, the fit
  guide and each product's size note follows the starting chart and the catalogue's measurements:
  change them with the chart.

## 12. Status

| Part | Status |
|---|---|
| Copy of Tenter, Next.js 16.5 (16.5.3 since the security release of December 2026), test fixes | Done |
| Brand (section 2) | Done: design B (design/brand); the palette in tokens.css under its own names, Albert Sans as the house face, the drawn wordmark (src/theme/logo.ts, src/ui/Wordmark), the icons, manifest and share image (scripts/brand/icons.mjs), the running stitch and marker paper, 4:5 product images; DESIGN.md describes it. The home page follows the mocks and the making band carries its words (section 8). Drawn: the home hero's cuff (a sky Oxford cuff, its white button cross-stitched in madras green, whole beside the headline and cropped around the cuff on phones; its caption names and links no shirt until production sews the thread, 2.6 and 2.7), the making band's lay plan, the 404's collar pieces and loose button, and the tape across the chest at A in the size guide drawer and on the help page (2.6; src/lib/drawings, src/ui/LayPlan). The fit and fabric card's extra rows wait (DESIGN.md §7) |
| Generated shirt images (4.5) | Done (scripts/shirtgen); their captions say they are illustrations. Editorial photographs done too: four free-licence Pexels photographs of shirts and shirt fabric, graded with sharp by scripts/images/grade.mjs, beside About's "Our range" and opening each journal guide, credited under each one and on /credits (photographer, source page, licence); the Tenter round's are gone. tests/unit/starting-images.test.ts checks every picture the starting content shows |
| Men only (3), catalogue and sizes (4) | Done: 10 shirts in 28 colourways, five fabrics, the shirt chart, shirt orders for the sample customers; a men-only guard replaces the toggle tests |
| T-shirts (4.6) | Done and hidden: the category, its fabric (cotton jersey), size chart and three stand-in products with generated pictures. Catalogue, Categories, Show beside T-shirts puts them in the menu, their page, search, the size guide and the sitemap at once; Hide takes all of it away (tests/e2e/t-shirts.spec.ts) |
| Copy and content (8) | Done. **The professional standard** (2.5, `design/brand/voice.md`) replaced the first round's slogans and asides ("We only make shirts." and its kind) on every page, email, SMS, form, refusal and office screen: what the shop offers, in the words an established clothing company uses. The home page leads with "Shirts for every occasion" and holds the new arrivals, Shop by category, a fabric story, "Why choose Stitchford", "Shop with confidence" and the journal; words for the whole range say item or product, so T-shirts (hidden until the owner shows them) never make a page untrue. Every collection has an introduction; About is one page; the journal holds three guides (how a shirt should fit; Oxford, poplin or linen; caring for cotton and linen) of the kinds Fit, Fabric and Care; the help pages (contact, delivery, returns and exchanges, size guide, FAQs) and the legal pages (terms, privacy, cookies, accessibility, grievance redressal) are written against the E-Commerce Rules 2020, the DPDP Act 2023 and Rules 2025 and the Legal Metrology rules (§11: the owner's lawyer before launch); the product page also declares the generic name, the sizes and customer care's email. Every money and time fact is a fact (`{{cashOnDelivery}}` included), reading right at ₹0. Taken out: fittings, alterations, repairs, the atelier, careers, the gifting band and the client advisor ("Customer care" everywhere). The copy rules in the office refuse "complimentary" and those offers; `tests/voice.ts` holds the standard's rules (no exclamation marks, contractions, hype, remarks, what the shop leaves out, cloth, services not offered or the former name), which tests/unit/starting-words.test.ts applies to every starting word and tests/e2e/voice.spec.ts to the rendered pages. The pictures are done too: the photograph on the home page, the 404's drawings, the tape in the size guide and the journal's photographs (4.5, 2.6, 2.7). Each size's inch range reads apart from the next and a shirt gives the same room in every size (4.4, tests/unit/size-room.test.ts). Waits for the owner and the lawyer (§11): the payment partner, the 2026 amendment's self-audit and helpline, the privacy policy's translations, who makes the clothes |
| Money rules (5) | Done, the table's last row included: alterations, fittings and repairs are taken out in the content step (the alteration window, the alteration and fitting promises and the careers address are no longer settings, and a stored Policies document with them still parses). EMI, gift wrap and gift notes, gift cards and store credit are gone (migrations 0008 to 0010); the delivery and COD fees, the free-delivery threshold, the express switch (off), the COD and UPI limits and 15-day returns are Policies settings with defaults, which managers change too (an empty field is refused, never saved as the default); totals() works out every fee and the GST inside it at the goods' rate; orders keep their fees (migration 0011); every surface, the invoice, the messages and the office show them; the help, FAQ, terms, announcement, home band and product page state them, the free-delivery rule through facts that word themselves ({{freeDeliveryPromise}}, {{deliveryCharges}}: "Free delivery across India" at ₹0); while express is off no words may state its facts. A return refunds the items; for a faulty, misdescribed or wrong item the return page promises the fees back and the office's return page asks staff to refund them. Reviewed after building (18 findings, all fixed) |
| Sale prices (5) | Done: every price a shirt is offered at is recorded with the change that made it (migration 0013; publishing, archiving and the seed included), the "was" price on every card, page, search result, the bag's wishlist and the structured data is worked out from the record, Sale holds only reductions the rule allows, the office says what a price will show before it is saved and lists the prices in the shop, and the terms and the Sale page say what "was" means (migration 0015 for a database loaded earlier, whose record starts at each shirt's current price) |
| Discounts (6) | Done: codes and automatic offers (a percentage with an optional cap, an amount off, any N for a price, a percentage off N or more), the rules and their split across the lines in src/lib/discounts.ts, who may use a code in src/server/discounts.ts, one discount an order (the larger saving, the offer when both save the same) with the reason when a code is not used; shown in the bag, its drawer, checkout, the payment page, the order, the messages, the invoice (its own column) and, for offers, on the pages of the products they cover; GST, the free-delivery threshold and the COD and UPI limits follow the discounted value; a refund returns what was paid, to the paisa, however the items come back; Shop, Discounts in the office (managers and owners) with the worked example beside the form and every change in the audit log (migration 0016). The seed starts with the offer and the code of this section, both stand-ins; a shop already loaded starts with none |
| Reviews (7) | Done: written from a delivered order in the account, one for each product and customer, and changed or removed there at any time (src/server/reviews.ts, src/lib/reviews.ts); read and published by managers and owners in Catalogue, Reviews, on the version they read, with the reason a customer is told when one is not published; the average, the fit, the newest five with more a button away and the structured data on the product page, the average on every card, all following a decision at once; reviews to check on the office overview; the guidelines on the terms page and what is kept in the privacy policy (migration 0017) |
| What the owner controls (13) | Done: the home page, the shop's identity and menus, its rules and its products (13.1 to 13.4, migrations 0018 to 0024); orders, returns, invoices, customers, complaints and staff; the catalogue; pages, the journal, menus and photographs (13.5 to 13.9, migrations 0028 to 0037); the words of every message to a customer (13.10); and last, an announcement with dates, several products changed at once, sold-out items last, sales figures, Before you open, Find a setting, a planned closing (13.2, 13.3, 13.8, 13.11), more kinds of discount and codes shown in the shop (6), papers printed together and orders confirmed first (13.3, 13.5), and the ways items are returned with the address, the first pickup day, the packing instructions and the account for a refund (13.6; migrations 0038 to 0040) |
| Messages and signing in (4.7, 10) | Done: emails are sent through Resend once its key is set, with retries, and the office shows whether each message was sent (migration 0026); customers sign in with a one-time code by SMS or by email (migration 0027). SMS and WhatsApp wait for the owner's accounts |
| Verification and docs | Done: the unit tests, the database tests and the browser tests of every journey at 1440 and 390 px pass on the version handed over; reviewers who had not built them read and walked the shop and the office more than once; a first deployment was rehearsed with the sample data and with an empty catalogue, and databases of earlier versions were brought up to this one and compared row by row. What only the owner can do is in sections 10 and 11, in the README (Putting it online) and in the office's Before you open |

## 13. What the owner controls

The owner's decision of 21 December 2026 (§1): everything a customer sees can be changed in the
office, and what stays fixed in code is listed, with the reason, in `src/server/site/README.md`. The
rules below are the ones a builder must keep; the screens' own words say the rest.

### 13.1 The home page (Site, Home page)

- The whole page is one document (`home.men`), edited on one screen with one draft, preview, publish
  and version history. "Why choose us" and "Services" had a document of their own before
  (`home.bands`, retired by migration 0018).
- **The first screen** needs a photograph and a headline. The label, underlined word, caption,
  paragraph and both links are optional, and the space closes up without them. Phones show the same
  photograph until another is chosen for them. One description serves both, so they show the same scene.
  The photographer's credit always stays.
- **New in** belongs to the first screen and can be hidden. It shows 3 products beside the photograph
  or 6 below it (one row from 1280 px, rows of three before); up to six can be chosen, in order, and
  the newest fill any places left.
- **New in is newest first everywhere** (home page, menus, search, the New in page): by the day an
  item first had a price in the shop, or the day it was entered. Ties keep the catalogue's order, and
  sold-out items follow the others while the owner has them last (§13.8).
- **Sections** follow in the owner's order. The shop's five (Shop by category, Featured fabric, Why
  choose us, Services, From the journal) can be hidden and moved, never removed. Up to eight more can
  be added, of two kinds: Photograph and text, and Row of products (3 to 6 chosen products, or the newest
  of a category). A link to a page that is not shown is left out, and a row with no items is not drawn.
  What is hidden is checked once it is shown again, so it never stops the rest from being saved. That
  holds for everything with a switch: a section, New in, size assistance, Shop the look, a link of the
  menus, the newsletter, an announcement, and the words of the Journal and Fabrics pages.
- Every heading and link is the owner's; left blank, the standard words are used.
- Shop by category shows a product's photograph, a library photograph with a caption and link, or
  nothing beside its list; item counts can be on or off, and a category can be left out of this
  section only. Why choose us has one to three points, beside the pattern drawing, a photograph or
  nothing. Services has up to four rows, then size assistance. From the journal shows one to four
  stories, four to start.

### 13.2 The shop's identity (Settings, Store details, Contact and legal, Appearance; Site, Announcement, Menus and footer)

- **Logo.** One upload for light grounds and one for dark, PNG or WebP. Clear margins are trimmed and
  each logo is scaled to cover the area of the drawn wordmark, so any shape sits well in the header,
  footer, checkout, invoices and the office; one more than ten times as wide as it is tall is refused,
  and one that is hard to see on its background is pointed out. Without one for dark grounds, the
  footer shows the wordmark. A wordmark as text may have 24 letters and shrinks to fit every header from 320 px, on
  two lines where that keeps it larger.
- **Icon.** One square upload of at least 512 px gives the browser tab, `/favicon.ico`, Apple devices
  and the manifest. Without one, the icons in `public/images/brand` are used.
- **Shared links.** The owner may choose a photograph, cropped to 1200 by 630, for pages without a
  picture of their own.
- **Search results.** The home page's title and description are the store's (Settings, Store details),
  no longer the home page's own; migration 0019 carries earlier words across. The title reads
  "Stitchford: men’s shirts". Codes from Google and Meta are added to every page.
- **WhatsApp** can be turned off or given a number of its own. While it is off, no page, message or
  sentence mentions it: a sentence keeps its other ways to reach the shop, a button, section or
  announcement about it goes whole, a page or story with a title about it waits until it is offered
  again, and size assistance offers a call. Telephone numbers may be landlines, mobiles or toll-free 1800 and 1860
  numbers. The company's CIN is optional and shows in the footer, at checkout and on invoices.
- **Manufacturer.** One name and address for the whole shop, when another company makes the clothing
  (Settings, Contact and legal): every product page made in India names it, and the terms of sale say the
  clothing is manufactured for the shop. A product may name its own; imported goods name their importer.
- **Announcement.** There is a usual announcement and one for certain days (Indian time), each with its
  own words, an optional short text and an optional link. The one for certain days takes the place of the
  usual one from its first day to the end of its last, even while the usual one is hidden; the usual one
  then returns by itself. Either may show at checkout, without its link.
- **Menus.** Each link shows on computers and phones, on one of them, or is hidden. The panel a menu
  link opens on computers shows nothing beside it, the category's first product, a chosen product or a
  photograph with words. Item counts and the newsletter can each be turned off, and up to six social
  media pages show in the footer, the phone menu and the structured data. The cards among the footer's
  payment methods are the one list of cards accepted: checkout, the payment page and the terms of sale
  name the same ones (`cardNames`, `src/lib/pay-methods.ts`).
- **Colours** can be typed as codes. Filled buttons have a colour of their own (`--button`), which
  starts as the ink; their words take the light surface or the ink, whichever is easier to read.
  Chosen sizes, checkboxes and switches stay in the ink. Every pair is checked for contrast, on the
  page, on panels and on dark backgrounds (4.5 to 1 for text, 3 to 1 for borders). A filled button may
  be any colour that stands out from what is behind it, so a yellow is allowed and a pale grey is not
  (`src/lib/site/contrast.ts`).

### 13.3 The shop's rules (Settings, Shop status, Policies, Delivery)

- **Shop status**, for managers and owners: Open, Not taking orders or Closed, with a message, an optional
  time to begin and an optional time to open again (Indian time). Until it begins the shop is open, and
  the Overview says when it will change. Not taking orders keeps browsing, the wishlist and the
  bag; the server refuses new orders and new payments, and a payment already begun may finish. Meanwhile
  the payment page shows the message where it leads back to checkout, and customers waiting for an item to
  be back in stock are written to once they can order it.
  Closed answers every shop page with 503 and one page (the wordmark, a heading of the owner's, the
  message, when the shop opens again, customer care), which Preview shows before it is saved, while
  signing in, the account, order tracking, payment callbacks and the help and legal pages keep
  working. Signed-in staff see the shop with a bar that says so.
- **Payment methods** can each be offered or not, and put in order; one at least is always offered.
  Checkout, the payment page, the bag, product pages, help and legal words and the footer's marks
  follow, and the server refuses a method that is not offered.
- **Cash on delivery** has an optional lowest and highest order value and optional PIN codes where it
  is not offered. After a failed online payment it is offered on the payment page when the order
  allows it, with its fee in the total first. Orders may wait on hold until staff have confirmed them with
  the customer: none (to start with), a customer's first, or all. The order's page and its confirmation
  then say that the shop may call. Releasing the order is the confirmation; the promised dates do not
  change, and orders taken by staff are not held.
- **Unpaid orders** hold their items for 10 to 60 minutes, as set, and for at least 10 minutes from the
  last payment begun, so an order never ends before the payment made for it. Overdue ones give them back
  when stock is read, and from the Overview. The first money to arrive while an order waits pays for it,
  whichever attempt brings it; what arrives after that is marked for a refund. Paid for in another tab,
  an order opens from every payment page left open, and one given up names the order placed since.
- **A lost answer.** When the connection fails as an order is placed, the same button opens that order, and
  the empty bag names it for an hour.
- **Limits.** An hour takes at most 10 orders from one customer, 10 for one mobile number and 100 from one
  network (`ORDERS_AN_HOUR`, src/server/orders.ts): stock is held, and messages are sent, as soon as an
  order is placed.
- **Names and addresses** a customer types hold no web or email address and no line break, and a message repeats
  them so that no mail program makes a link of them (`src/lib/typed-words.ts`): the confirmation goes to whatever
  email address was typed, and nobody can have the shop send another person a message of their own. A customer is
  greeted by the given name, "Venkatesh" for "R. Venkatesh" (`src/lib/given-name.ts`).
- **An order that goes to somebody else** is its customer's: with another name for billing, and no GSTIN, that name
  greets them, stands in the account and under their reviews, and their own address is the one the next checkout
  begins with (`customersAddress`, `src/server/saved-addresses.ts`). The office finds the order by either name.
- **Working days.** The weekdays of dispatch and of the courier, the days an order takes to prepare
  (one to start with; none means the same day before a cut-off hour) and named holidays. Every date
  customers read is counted in them (`src/lib/working-days.ts`): dispatch, delivery and return pickups.
  Refunds count the bank's days, Monday to Saturday. A placed order keeps the dates it was given, and
  one whose delivery date has become later since checkout showed it is placed only once the customer has
  seen the new date.
- **Where the shop delivers.** PIN codes, or their first digits, can be left out, with the message
  customers read in the delivery check, at checkout and in the address book; the server refuses an
  order there. A billing address may be anywhere in India. PIN codes the shop does not know can be
  added, and wrong towns corrected.
- **One PIN code everywhere.** Product pages, the bag and its drawer give the delivery date, and a remote
  area's fee, for the PIN code the customer checked last in that browser (one given at checkout counts);
  until there is one, for the default address of a signed-in customer. Checkout goes by the address there.
- **Delivery fees.** Remote areas may have a fee of their own in place of the standard one, which the bag
  and checkout use once the PIN code is known; the order value for free delivery is the same everywhere.
  Express delivery may be free from an amount, or always: it is then described as free, never as ₹0.
- **Couriers.** A list, with the address of each one's tracking page; the first one offered is the
  usual one, named before dispatch. "Own delivery" is always there and needs no tracking number (an AWB
  has 6 to 30 letters and digits). The
  delivery code is made by the shop, given by the courier, or not used; a parcel keeps the code and the
  tracking address it was dispatched with whatever the settings say later. A tracking address can be tried
  with a tracking number before it is saved.
- **Limits of an order.** The most of one item (5 to start with), the most items in all and a minimum
  order value. The minimum counts the items at their prices, before any discount, so a code never takes
  a bag below it. It cannot be saved above the most a payment method on offer takes. A bag past a limit,
  or with an item sold out meanwhile, says what to change in place of the checkout buttons.
- **Stock messages.** Whether customers read that stock is low, and from how many; the number staff see
  as low is separate, and Sold out always shows. Notify me can be turned off; requests already made
  are still answered.
- **Checkout's optional parts:** ordering without an account, a GSTIN and the newsletter tick (on to
  start with), and delivery instructions (off to start with).
- **Words follow the rules.** A sentence of a page may show only while a payment method, a delivery
  code, Notify me or a limited delivery area applies (`offered`), and details such as
  `{{dispatchTime}}` state the setting. Migrations 0022 and 0024 brought earlier pages to these.
- **An exchange** suggests the next size up for "Too small" and the next down for "Too big", among the sizes with
  enough left for the quantity returned. A size with fewer is named with how many are left, and cannot be chosen.
  Items of one return exchanged for the same size share its stock, when staff change one of them as well.
- **Fixed pages** (About, credits, terms, privacy, delivery, returns, contact, the size guide) can be
  edited, never removed or unpublished, because checkout and the products link to them.
- While payments are in test mode the Overview, Orders and Policies say so, and a test payment is
  marked on its order. A message is said to be queued until a service that sends it is connected.

### 13.4 Products (Catalogue, Products, Categories; Orders and Returns for stock)

- **A stock count is the number on the shelf.** The office takes off the pieces sold and not yet
  packed. Cancelling an order or receiving a return asks which items go back into stock.
- **Add product** needs a name and a category. The product's page then lists what publishing still
  needs, each line a link to its field: the fabric line, summary, description, composition, country of
  origin, HSN code, a price, a colour with sizes and a main photograph. Stock is not needed: a
  product can be published sold out.
- **A category sets what its new products start with** (HSN code, GST, size chart, fabric, country of
  origin, care) and what one item is called; a product may have a word of its own.
- **Composition** is the declared fibre content, and the care label on the product page takes its fibres
  from it alone. Fabric details, when filled in, is what customers read in Fabric & care: fibres in it
  that do not agree with Composition are not saved, and without any it stands below Composition.
- **Duplicate** makes a draft with a new name, address and style code and no stock. **Delete** is only
  for a product never published or ordered; anything else is archived, and stays on its orders.
- **Photographs** belong to the only colour a product has. When a second is added, those without a
  colour go to the first (migration 0021 for products stored earlier); drawings stay for every colour.
- **One size** is only for a product with a single size. Indian sizes come from the live size charts;
  a placed order keeps the label it was placed with.
- **Search** matches the name, fabric line, summary, colours, fabric, category and search words
  together, so "white shirt" finds white shirts. Capitals and accents make no difference ("écru" finds
  Ecru, and "ecru" a colour named Écru), and a sign such as % is looked for as it is typed.
- **Colours and sizes** can be hidden from the shop, one by one or in one step across the product,
  and shown again: a hidden one is not sold, counted, filtered or searched. One never sold and without
  stock can be deleted. A colour may be listed under another name in the colour filter. A new colour starts
  with the swatch the shop shows for that name, or one read from it ("Navy stripe").
- **Product details** may hold up to six lines of the owner’s own, the pieces in a pack (the page then
  shows the price of each, and GST on clothing follows it), and a manufacturer or packer of another
  name. A product may be marked as not returnable: customers read it on the page, in the bag and at
  checkout, a faulty or wrong item can still be sent back, and the order keeps what was true when it
  was placed.
- **You may also like** can be chosen by hand; left alone, the shop chooses. Search results and shared
  links may have a title, description and picture of their own.
- **Preview** shows the page with the changes not yet saved. Details saved by someone else in the
  meantime are never overwritten.
- A product that leaves the shop is marked and left out wherever the site's words show it (the home
  page, Shop the look, stories, menus) and never stops those screens from saving. Customers can still
  exchange it while another size is in stock.

### 13.5 Orders (Shop, Orders; Settings, Policies)

- **New order.** Managers and owners take an order by phone, on WhatsApp or at a stall. Each order keeps
  its source, and Orders filters by it. Items are priced and taxed as at checkout. The limits on cash on
  delivery, quantity and the smallest order may be passed; stock, PIN codes and a customer for whom
  cash on delivery was stopped may not.
- **A discount given by staff** reads "Discount on this order". It replaces a running offer, needs a
  reason and never takes an order below ₹0.
- **A replacement** is free of charge and linked to its first order. It takes stock, has a delivery
  note in place of an invoice, and counts neither in the sales figures nor among the customer's orders.
  It begins with what the customer has: not with items in a return, and with the new size of an exchange.
- **An order that a discount covers in full** has nothing to pay: no payment is taken or recorded, no cash on
  delivery fee is charged, and nothing is collected at the door. Its invoice says that no payment is due.
- **Until the first dispatch** the details, a size or an item can be changed. When an item is cancelled, the
  others keep their share of the discount, the fees stay as charged, and the refund is what was paid for the
  item. Once the order has a credit note, its items stay as they are. After the first dispatch, an order is
  sent again whole or cancelled. Its name, address, contact details and delivery date can still be corrected
  while it is with us, but its GST invoice has been sent: the state, the billing name and the GSTIN stay,
  and the first address is kept as the billing address.
- **Undelivered parcels.** A failed attempt, a parcel returning to us and one lost by the courier are
  recorded on the order. Meanwhile customers read "Delivery not completed", with no delivery code.
- **The latest tracking update says where a parcel is.** One recorded late, with its earlier time, takes its
  place in the tracking and changes nothing else, and only a parcel out for delivery today is announced.
  A failed attempt recorded late changes neither the status nor the delivery date, and no message is sent,
  unless its parcel is being returned to us: that is what happens next, whatever the time.
- **Steps can be undone:** back to To pack, the latest tracking update, a wrong courier or AWB, and
  Delivered, for one day and not after a refund recorded since the delivery, a return or the courier's
  payment; the order's page says why. Removing an update puts back the delivery date it had moved. A
  parcel that has turned back stays on its way back until the courier tries again, and no update is
  removed while the order is on hold.
- **Two people at one order.** A form opened before someone else changed the order saves nothing. It says
  who changed it and when, and opens the latest version. The same holds for a return, a customer and a
  product.
- **When no message can reach a customer** (an order without an email address while only emails are
  sent), every step of an order, a return or a refund asks staff to tell them by phone, and to give them
  there what the message would hold: the tracking number and the delivery code at dispatch, the return
  number and the pickup date of a return. Otherwise it says that a message is queued.
- **What the customer reads of the payment.** The order's page states what was really paid, whatever the
  order comes to since, and each refund: that it will be made, or the day it was, and why for a cancelled
  item or a return. An order that was cancelled before it was paid for says why (a new order in its place, or a
  payment session that expired), leads to the new one, and says that nothing was charged.
- **Running late** counts from the day after the delivery date given to the customer (Indian time).
- **Cash with the courier** lists cash and courier UPI collected by outside couriers and not yet paid
  to the shop. Money paid to the shop's own UPI and own deliveries are not in it.
- **Several orders at once:** up to 100 can be packed, dispatched, printed or downloaded together, with
  an AWB for each parcel.
- **Paper.** The GST invoice prints in the office from Packed, and customers open theirs from dispatch,
  and keep it while a parcel that came back or was lost waits to be sent again.
  An invoice's totals are never divided between two sheets, and take the last items over with them where the browser can.
  Packing slips carry no amounts, and may carry a note of the shop's. Address labels print four A6 to an A4
  sheet, or one to a label of 100 by 150 mm. GST invoices print together for up to 100 orders, one to a
  sheet. The picking list leaves out orders on hold, which the Overview lists with the reason for each.
- **Customers can cancel online** (off to start with): the whole order, until it is packed. The items
  return to stock, and a refund due is recorded and the office told of it. The FAQs and the terms follow the
  setting. A replacement is cancelled by customer care. Where no button is offered, the order's page asks the
  customer to contact customer care before dispatch, and says that cancelling is free of charge.

### 13.6 Returns, refunds and GST (Shop, Returns; Settings, Policies, Contact and legal)

- **A return fee** (₹0 to start with, at most ₹1,000) is deducted from the refund, once for each return.
  It is never charged for an exchange or when any item in the return is the shop's fault, and an order
  keeps the fee it was placed with. Customers read it beside the amount wherever the refund is told: in the
  messages, from the day the return is booked, and on its page.
- **The reasons** are the owner's list, each with Offered and Our fault. At least one reason marked Our
  fault stays offered, and "Delivery arrived late" is offered on every order. The law does not allow a
  shop to refuse, or charge for, the return of a faulty, incorrect or late item, so no setting can.
- **An item is sold** on the returns policy, for exchange only, or as not returnable, and one setting
  covers every Sale item. Customers read it on the product page, in the bag and at checkout, and the
  order keeps it. While exchanges are off, "exchange only" means not returnable for new orders, and an
  item of an earlier order can be refunded instead.
- **Exchanges** can be switched off. The new size is handed over at the pickup or sent afterwards;
  always afterwards when the customer sends the parcel. An item that comes in one size is exchanged for the
  same again when the fault is the shop's. It has a replacement, never a new size, in the shop, the messages
  and the office, which all take the words from one place (src/lib/sizes.ts). Nothing is held in stock for an
  exchange: when the last of its new size is sold, the Overview and the list of returns mark it, so that staff
  can agree another size or a refund before the courier calls.
- **A return names its item** in the message that confirms it, in the account and under the order. When the order
  holds the same product in another colour or size, both are given, and of an item ordered more than once, how
  many the return is for ("quantity 1 of 2").
- **Once nothing more can be returned**, because the window has closed or every item is back or in a return, the
  order's confirmation, its page in the account and Track an order say so in place of the promise.
- **How items are returned:** doorstep pickup, or the customer sends the parcel by tracked courier. While
  customers send it, nothing in the shop mentions a pickup or calls a return free, and the courier charge
  is reimbursed up to the amount in Policies, and in full when the reason is the shop's fault. Staff may
  arrange either way for one return.
- **The address for parcels and returns** (Contact and legal), with a telephone number of its own, stands
  on address labels, the return form, the help page, the terms and the messages. Left blank, it is the
  registered office. Invoices and the footer always show the registered office.
- **The first pickup day** is 1 to 7 working days after the request (1 to start with). Customers choose from
  three days beginning with it; staff may choose an earlier one. The day a parcel was collected is kept
  with the return and shown to the customer.
- **Packing instructions** (optional, up to 300 characters) are one text for the return form, the message
  that confirms a return and the help page. Page details in double braces are refused there.
- **The account for a refund** of an order paid in cash is asked for on the return form (a UPI ID, a bank
  account, or by phone) and can be changed on the return in the customer's account until the refund is
  paid. Customers, messages and History read it in part (me••••@okaxis); until the refund is paid only the
  office's Refund dialog shows it in full. A refund is refused when the account has changed since the page
  was opened.
- **Staff can book a return** for a customer, change an item or its pickup, and record a parcel the
  customer sends. Outside the policy it takes a manager and a reason. Replacements, and stall sales
  without an address, are returned through customer care, as their messages, the account and Track an
  order say; a stall sale is promised no doorstep pickup. An address is asked for when a pickup or a new
  size needs one, also when an item of a return without one is changed to an exchange, and a replacement's
  refund is issued on its first order.
- **Items not accepted** are sent back, with the reason the customer reads, before the return can be
  closed. Only when the customer has said that they do not want them does a manager or an owner record
  that instead, and nothing is sent. A return can be closed without a refund, and no message is sent. A
  return the customer sends reads "Awaiting the parcel" until it is received.
- **A return with a refund and an exchange:** the new size is sent before the other items are refunded. A
  return refunded first stays in progress until its parcel has gone, and an item not yet sent can still be
  changed to another size, or refunded for its own amount only. An item is said to be refunded only when a
  refund was paid for it. Of one that no refund was made for, the shop and the office say that none was due.
- **The customer's courier charge**, reimbursed up to the limit in Policies, is an expense of the shop:
  never part of the refund, nor of a credit note.
- **The Refund panel** says who makes the refund, by the way chosen: the payment provider at once, or staff
  first, by a transfer or in cash, before they record it.
- **A refund is paid once.** While the payment provider is being asked, nobody can withdraw the refund or pay it
  another way. When the provider has not confirmed it, either is possible only after staff have ticked that the
  provider has not made it. An answer that comes later is recorded all the same: a refund that had been withdrawn
  is back in the books, and one already paid another way is written in History, with a warning to staff.
- **How soon a refund arrives** is said for how it is made, in the shop and in messages: the UPI time for a
  payment by UPI or a refund to a UPI ID, the time for cards and banks for the others, and both, each with
  its payment methods, where that is not known (`refundWithin`, src/lib/refunds.ts). The time to check a
  return is counted from the same day and cannot be saved longer than a refund takes. A refund in cash is
  said to be in cash, with its time until it is paid and no date after that, as the customer then has it.
- **A return's credit note** is for what was refunded for it, whatever else was paid by mistake. A second
  payment given back has none.
- **GST for a month** lists the invoices and credit notes issued in it, each by its own date, and leaves
  out test payments and replacements.
- **The invoice's fixed lines.** Every tax invoice is marked "Original for recipient" under its title (CGST
  Rules 2017, rule 48). With an authorised signatory it has a line to sign on above the name; without one it
  says that it is computer-generated and needs no signature.

### 13.7 Customers, complaints and staff (Shop; Settings, Staff, Office notices, History)

- **Customers** lists accounts and guests, a guest by mobile number. Managers and owners correct a
  customer's details, stop cash on delivery for one, withdraw a consent at the customer's request,
  write to them and download a copy of their data. A consent is given only by the customer. They can also
  add an order placed without signing in to the customer's account, after checking its name, date and total
  with them.
- **Erasing** a customer keeps orders, payments, invoices, returns and answered complaints, as the law asks,
  and waits for anything still open. History keeps their number and address masked. A number or address that
  another customer has too stays with them, and only messages about the erased customer's own orders and
  returns go. The same holds for an address a customer has only typed, which one wrong letter makes somebody
  else's: everything held for it is given out, or erased, only when staff know that it is the customer's
  own. The contact details an account had before are kept with it and erased with it. When an erased order
  is returned later, what is written about it goes 48 hours after nothing about it is open.
- **An unused account** is closed 48 hours after its notice was sent. A notice never sent closes nothing.
  An order placed without signing in, with the account's mobile number or confirmed email address, counts
  as use.
- **Personal data that is no longer needed** is deleted each day when the privacy policy says: ended sessions
  with a guest's bag and wishlist, old sign-in codes, messages after two years, answered complaints after
  three, sign-ins and downloads in History after one, and Notify me requests 90 days after the answer. A
  return completed three years ago keeps what belongs to its order's accounts and loses what identifies the
  customer and what was written about it: the notes on it, and the words and parcel numbers in its History.
  Nothing that still waits for an answer, a refund or a parcel goes, however old it is.
- **The server's log** names what failed and holds none of a customer's words: the values of a database
  statement are left out of its error (`valuesUntold`, src/server/db/pool.ts).
- **Complaints** have a GR number, and are acknowledged and answered in writing within the times the
  grievance policy gives. When no message can reach the customer, the office asks staff to give the number by
  phone and to send the answer in writing themselves.
- **The newsletter's unsubscribe link** is signed, and works without signing in and while the shop is
  closed.
- **An address has unsubscribed** only when its owner asked for it: with the link in an email, in an account
  that signs in with it, or through staff. It stays so until its owner asks again: with the tick at checkout,
  beside an order that goes to it; in an account that signs in with it; or through staff (Newsletter, Add a
  subscriber). The form in the footer leaves it as it is and answers every address alike, so it never shows
  who is or was on the list. An account where the address was only typed says to sign in with it.
- **The newsletter of an account** goes to a new email address with the consent as it was given, whether the
  customer or staff change it. The old address leaves the list unmarked, so it can join again. A new address
  that has unsubscribed ends the newsletter, and the answer says so. An address that was only typed may be
  somebody else's: the account ends only what was joined there, never what was joined, before or after, in the
  footer, with an order placed without signing in or through staff, and says how to stop a newsletter that
  still comes.
- **Staff.** An owner can hold ten recovery codes, each of which sets a new password once. Owners see
  every change in History, and can sign a device out.
- **Office notices** email the addresses the owner lists about new orders, returns, refunds and sizes that
  sell out. They name the order, return or size, never the customer.

### 13.8 The catalogue (Catalogue; Site, Collections, Fabrics page)

- **Collections.** Beside the categories the shop has New in, Sale and All products (hidden to start
  with), each of which can be renamed, shown or hidden, and collections of products chosen by hand. All
  products has no menu link to start with; showing it says so and where to add one.
- **The order of products** is one order for the whole shop: every category, All products and search
  follow it, and a new product starts first. New in opens with the newest and Sale with the largest
  reduction until the owner orders them by hand. Products not shown now (unpublished, or in a hidden
  category) keep their places when others are moved. A product can be moved first, up, down or straight
  to a position.
- **Sold-out items last.** Every collection, category, search result, fabric page and row the shop fills
  itself shows them after the others, whatever order the customer chooses, until the owner turns this off.
  An item is sold out when every size is (every size in the chosen colours, where a list is filtered by
  colour). It returns to its place with the stock, and products picked by hand keep their order.
- **Several products at once,** ticked in the list: a new price (by a percentage or an amount, to the rupee
  or to a price ending in 9), a badge, how they are returned, a hand-picked collection, and New in with or
  without the badge. Each change is shown before it is made and reported product by product. A new price
  changes the regular price only: a sale price, running or planned, stays, and "was" stays the lowest
  price of the 30 days before the sale (§5).
- **Filters.** Any filter can be turned off, and each collection has a default sort order. Price ranges are
  two to four round bands worked out from the collection's prices, colours are grouped by the family
  the owner gives them, and a filter with one choice is not shown. An address may name a size or a colour
  in any capitals (`?size=m`).
- **The colour asked for.** A list filtered by colour shows each product in that colour, and a list
  filtered by size shows it in a colour that comes in the size; a search for a colour ("blue shirt") does
  the same, and also finds a colour by its family. The product page then opens in that colour, which its
  address names (`/products/the-oxford-shirt?colour=sky`), as it does from the wishlist, the bag, an order and
  a "back in stock" message. A heart saves the colour and size shown: the wishlist holds each colour of a
  product on its own, once, and names the colour when the product comes in more than one. The plain
  address opens the first colour, and is the only one given to search engines.
- **Sales with dates** may be set on several products at once, as a percentage (to the whole rupee) or
  one price, with a start and an end in Indian time. The "was" price is judged when the sale starts (§5).
  A sale replaces the product's sale of the moment for good, and the form says so. It is set, ended or
  cancelled only over the price and sale the page showed.
- **Size charts** can be added for other garments. The size guide shows an added chart only while a
  product in the shop uses it, and a chart in use cannot be removed. It opens in inches, for every size
  system except one size. Garment measurements on a product page are the product's own: a change to a
  chart does not change them, and the screen says so.
- **A category's page** says what it still needs before customers find it, and adds its menu and footer
  links. The first point is the product type, what one item is called: it is asked when a category is
  added, and marked missing while customers would read "Shirt" for something else. A category without
  items is left out of the menu, and Shop by category goes when nothing is listed.
- **A category added at an address the starting content wrote words for** (`/men/linen-shirts` in a shop
  that starts empty) shows the owner's own description, never those words.
- **Fabrics** can be hidden one by one, or the whole Fabrics section at once, with every link to them. A
  knitted fabric is "made in" a place, a woven one "woven in" it. One kept off the shop by the hidden
  section, or by the hidden categories of its products, reads Hidden in the office, and showing it says
  when customers will see it. After its name, origin or weight changes, the office asks to check its
  products, which state their own fabric line and fabric details. While no fabric is shown, the Fabrics
  page says so and leads to the new arrivals, as an empty collection leads to the others, and the
  sitemap leaves it out.
- **Names and links.** Renaming a category or a collection renames the links that read its old name; "In
  a sentence" holds how a proper name reads after other words. Where the new name would take a text past
  its length, that text keeps the old one and the answer names the page. A link to anything not in the
  shop is left out everywhere, and its words stay.
- **A collection's page** has an introduction (two lines on phones, with Read more), a picture, which is
  also the one for shared links, and Shop the look after its first, second or third row, or hidden.
- **Prices and stock** can be downloaded, changed in a spreadsheet and uploaded; every change is shown
  before it is made. The file also holds each figure as downloaded: a cell left alone changes nothing,
  and one edited from a figure the shop no longer has is listed with both figures and not applied. A
  comma counts only between thousands or lakhs, and a point never does. The stock in the file is what can
  still be sold; the items sold and not yet packed, which a count of the shelf finds too, are named beside it.
- **Ratings and reviews** can be hidden from the shop, with the section about them in the terms of sale. They
  are kept, so the privacy policy still speaks of them, and appear again when shown.

### 13.9 Pages, the journal, menus and photographs (Site)

- **Campaign pages** live at /offers/<name>: a photograph across the page, a title, an introduction, one
  button, then sections. The shop starts with none.
- **Drafts** may be saved unfinished. What is missing is listed as "To finish before publishing", and the
  full checks run on Publish. Pages, stories, the journal page, the home page, collections and menus can be
  published at a set time (Indian time); the change shows within a few minutes of it.
- **Links** are chosen by name, or typed as another address. A link to something not in the shop reads as
  plain words, and a button, tile or menu link to it is left out until it returns. A new link to an address
  without a page is refused; one already published is noted and never stops a save, so the owner of a shop
  that starts empty can change every screen before its first product. Words written like a link that the
  shop cannot open are refused with how to add one, and so is any link in words that are shown as they are
  typed (a product, a setting, a message), so no page shows a link's brackets. A link to the shop's own page
  pasted in full is kept as its address in the shop, and follows the page when it moves.
- **Lines.** A line break typed in a text of several lines (a paragraph, a caption, an introduction, the
  description of a product or a fabric) is a line break in the shop, as in a message, so an address or
  opening hours keep their lines.
- **Taking something off the shop** says first what links to it. A page still linked to can be
  unpublished, not removed. About and Credits can be unpublished once nothing links to them; the other
  fixed pages can be neither unpublished, removed nor moved.
- **Web addresses** of pages, stories, products, categories, hand-picked collections and fabrics can be
  changed: links follow, and the old address sends visitors to the new one (Old addresses, where the owner
  adds others). A link in a text without room for the new address keeps the old one, which leads on.
  Browsers ask again each time (308, `Cache-Control: no-cache`), so an address can be changed back.
- **Earlier versions** can be viewed and restored; a removed page or story comes back as a draft.
- **Words being typed are never lost to another button.** On a screen with several forms, a step that opens the
  screen anew (Change address, Restore) waits until what is typed is saved; one that does not (Hide, Pause,
  Unpublish) leaves it as it is, and it can still be saved.
- **The journal** can be hidden as a whole, stays out of search engines until it has a story, its story
  categories are the owner's list (Fit, Fabric and Care to start with), and "Read next" is optional.
- **Standard wording** holds the shop's standing lines: Page not found, the empty bag and wishlist, a
  search without results, the error page, signing in, the headings of the order confirmation (with a
  sentence of the owner's own), and the introduction and notes of Track an order. The labels of the shop's
  own buttons are fixed, and so are the steps, delivery and payment lines that follow each order; the
  screen says so.
- **Photographs** can be uploaded several at once, cropped, and replaced everywhere they are used.

### 13.10 Messages (Shop, Messages; Messages, Wording)

- **The words** of every email, SMS and WhatsApp message to customers are the owner's (managers and
  owners edit, assistants read). `src/content/messages.ts` holds the starting words, and only what
  differs from them is stored, so a later correction in the code reaches every text the owner has not
  changed. Only the invoices and the office's own notices keep their words in code.
- **Details.** The order's number, date or amount in a message is a "detail" (Insert a detail). A
  sentence, or words in brackets, with a detail that does not apply is left out; sentences are recognised
  in English and in Hindi. A detail a message must keep, such as the order number, the sign-in code or the
  refund amount, cannot be published away, and neither can one the message does not have. A detail that
  does not always apply is not published in the same sentence as one that must stay, so no sentence ever
  goes out with a hole in it.
- **Drafts.** All messages share one draft and one version history. A draft may be unfinished; it is
  published, now or at a set time, only when every detail is right.
- **The preview** is live: the email in its real look with example details, also without those that do not
  always apply, and the SMS with its length and the number of SMS it is charged as.
- **Words no longer valid** after a change of the shop's code give way to the original wording, and the
  wording screens say so.
- **The confirmation lists the order** (email): each item with its size, quantity and amount, marked “not
  returnable” or “exchange only” where it is so, the discount, delivery, the total and the delivery address
  with its landmark. A message to the mobile number keeps to the date and the total. **Out for delivery**
  reminds a customer who pays in cash of the amount to keep ready (`cashToCollect`,
  `src/lib/office-orders.ts`, which the order's page and the address label use too). An order with nothing
  left to pay is never asked for cash.
- **Back in stock** is sent only while its own product is on sale and the shop takes orders, whatever its
  words say, and whether or not that product has been given another web address since.
- **A message is sent while it is true.** Out for delivery is not sent after its day, a sign-in code after its
  ten minutes, or any other message more than a day late: the order's page says that it could not be sent in
  time. A complaint acknowledged after the day of its answer names no day.
- **Six messages may be switched off:** Out for delivery, Order delivered, Return picked up, Exchange
  completed, Return received and Exchange received. All others are always sent, each with the reason. A
  message that is off is never queued, and no page or office line promises it (`sendsMessage`,
  `src/server/senders/updates.ts`).
- **The sender's name, the reply address, the closing words** and the line at the foot of emails are the
  owner's. The address emails come from is set in the hosting (`EMAIL_FROM`).
- In an email the order summary and the GST invoice are set apart between hairlines: the summary with its
  amounts in a column of their own, the invoice in small type. Both are always a paragraph of their own,
  wherever the owner's words put them. Any other paragraph keeps its line breaks as typed.

### 13.11 The office itself (Overview, Sales figures, Find a setting)

- **Before you open** stands at the top of the Overview, for managers and owners, until everything on it is
  done or an owner hides it (Settings shows it again). Each line leads to its screen, and a contact or
  legal detail that is still the one the shop started with is marked Sample. A shop that starts empty is
  asked for its first product, and one on Vercel for a place to keep photographs.
- **Sales figures** counts orders between any two dates (Indian time), by day or by month and by product
  with its colours and sizes: on the day an order was placed, at what it came to; refunds on the day they
  were paid. Cancelled orders, replacements and orders paid in test mode are left out, and the page says
  so. Downloads are recorded in History.
- **The menu** opens one group at a time. **Find a setting**, in the header of every screen, leads from the
  owner's own words to the field itself (`src/lib/office-finder.ts` lists every section; a test keeps the
  list complete). "Google title" leads to every screen where one is edited, and the words read on a product
  page ("made in India", "badge", "composition") lead to Products. Policies, Delivery, and Menus and
  footer start with links to their sections.
- **A form waits until its page is ready** (`OfficeForm`), so nothing typed early is lost.
- **A form is saved once.** When the connection is lost before the answer arrives, the office says so and
  the same button can be pressed again. Every form is then answered "Already done." with what was saved, and
  nothing happens twice: no refund is paid, no price raised, no stock received and no customer written to
  again. When the form was changed in between, it is saved as changed, or it says what had been saved. A
  refund from a page opened before a colleague refunded the same order is refused, with who and when.
- **Nothing done with the keyboard happens twice.** Enter held down, or pressed on after a step has been
  confirmed, does not open its dialog again and repeat it.
- **Without a connection** every screen stays as it is, the Overview and the sign-in page included, and says that
  the office could not be reached. A page opened before an update of the shop asks to be reloaded.
- **Links work while something is being saved.** The work goes on after the page has been left. If it is refused, a
  message names the page it was made on, with the way back.

## 14. Ideas for later

None of these is needed to open the shop. Each was considered while the office was built and left out;
the list tells whoever works on the shop next what is not there.

- **Home page and menus.** The owner's own pictures for the categories, reviews on the home page, video,
  and the owner's own links in a menu panel.
- **Catalogue.** A product published at a set time, a last day for a whole page, pictures for colour
  swatches, a cost price with the margin in Sales figures, and lists of more than 600 products
  (`MAX_PAGE`, `src/lib/listing.ts`).
- **Orders.** An order taken by telephone that waits for an online payment, and a reason when a customer
  cancels online.
- **Returns.** Photographs sent with a request, and one rule for the whole shop that items are exchanged
  only (each product, and the Sale, can have it now).
- **Customers.** Newsletters written and sent from the office, an invitation to review after delivery, the
  shop's reply to a review, and a list of the words customers search for.
- **Words and papers.** The search titles of the fixed pages (the bag, search, checkout), the labels of the
  shop's own buttons, and a picture of a signature on the invoice.
