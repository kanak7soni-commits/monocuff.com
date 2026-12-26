# Selvedge: storefront design system, second edition

**Status:** built: the storefront in this repository follows it, as amended for Stitchford (design/STITCHFORD.md). The visual design lives on the canvas:
https://claude.ai/artifact/LNoQvaKi2GaGtkRGj9id7L (29 boards across four pages: System, Desktop pages, Mobile, Other stores).

**Brand:** *Stitchford*, an Indian shop for men's clothing, in Indian rupees (design/STITCHFORD.md). The boards were drawn for *Tenter*, a stand-in luxury label; the build wears Stitchford's brand (`design/brand/`, STITCHFORD.md §2): its palette, Albert Sans as the house voice, the drawn wordmark and icon, and its own details. Where this file and the boards differ on colour, type or motif, this file (and STITCHFORD.md) wins. Every name, price, policy, address and date is stand-in content to replace (see §16).

**Scope:**
- A luxury clothing store for women and men, with a Women / Men switch while both are open; either can be turned off (SIDES.md). **Stitchford sells men's clothing only** (design/STITCHFORD.md §3): the switch, the closed-side page and every Women choice are gone, and the shop reads as the one-side state below, for good.
- The same pages can be re-skinned for other kinds of store (see §15).

**What changed in this edition:**
- Rupee pricing with GST-inclusive display.
- An India checkout: PIN code, UPI first, cards, net banking and cash on delivery (the boards add EMI; Stitchford offers none, STITCHFORD.md §5).
- One glossary of retail terms.
- Professional customer copy throughout.
- One header, footer and product card on every page.
- A lighter page ground.
- Photographed swatches.
- One live season.
- Six new screens:
  - order confirmation;
  - sign-in with a one-time code;
  - wishlist;
  - payment states;
  - return request;
  - the phone filter sheet.

---

## 1. The idea

*selvedge, n.* The self-finished edge of a woven cloth, which keeps it from fraying. Mills weave a coloured thread into it, so a length of cloth can always be traced back to where it was made.

A garment is judged at its edges. Selvedge applies the same idea to a shop:

- The pages themselves are calm and generous.
- The craft is concentrated in the finishing: the edge, the woven label, the swatch, the care label, the order summary.
- Each of those details is borrowed from how clothes are actually made and sold.
- Each one carries real information, and each has a short list of places where it is allowed.

The palette is a shirt. **Oxford** grey is the fabric, **poplin** the white of a cuff, **ink** the stitching that holds it, and a single **madras-green** thread is the brand's signature: a row of stitches along the top of every page, as topstitching finishes the edge of a garment (§7).

## 2. Principles

1. **Calm pages, crafted edges.** Use space and quiet type everywhere. Put the detail at edges, labels and seams.
2. **Every detail is information.** Labels say where a piece was made, swatches name the fabric, and captions give the model's height and size. Nothing is ornament alone.
3. **Shopping stays familiar.** Navigation, filters, the buy box, the bag and checkout follow tested patterns (Baymard, NN/g) and the conventions Indian shoppers expect. The editorial voice lives in stories and campaigns.
4. **The clothes carry the colour.** Oxford, poplin and ink frame the pictures, so a sky Oxford or an olive linen reads true. Madras green appears only as a thread (the edge, the underlined word, a small mark) and for "In stock"; bengal red only for errors and Sale; neither is ever a wash, and the green never sits behind a product.
5. **One system, many stores.** Change the colours, the display typeface and the motifs, and the same pages sell ceramics, skincare or coffee.

## 3. What we avoid on purpose

These patterns now make a site read as template-made or AI-generated.

**First generation:**
- Inter, Poppins or Montserrat as the brand voice.
- Purple or indigo gradients.
- A centred hero with two buttons, then a logo row.
- Identical rounded cards with soft shadows, and cards with a coloured left border.
- Glassmorphism, bento grids and emoji icons.
- Fade-up on every section.
- Empty copy such as "Elevate your everyday".
- The "Free shipping / Easy returns / Secure checkout" icon row.

**Second generation**, which models reach for when asked to look "less AI":
- A cream background (about #F4F1EA) with a serif display face and a terracotta accent.
- Tracked capital-letter labels above every heading.
- "A · B · C" meta strings.
- Monospace micro-labels.
- An arrow on every link.
- 01/02/03 numbers on things that are not a sequence.
- One italic word in a headline.

**Copy tells**, the client's own complaint: "AI coders use wording as the prompt tells":
- Interface text that describes the interface ("S selected", "choose one", "letter sizes").
- Internal design names shown to customers ("Docket", "chapter", "Cloth library").
- Template variables left visible ("[YOUR PHONE]").
- Mannered headlines ("Winter, in slate") and invented idioms ("the long weather").
- Manifesto lines ("three things we will not do by machine").

**Fashion-site clichés** in 2025–26:
- A giant wordmark across the footer.
- Entry pop-ups and stacked country pickers.
- Preloaders, custom cursors, marquee tickers and WebGL hover effects.
- Scroll-jacking.

Selvedge, in Stitchford's brand, answers each of these differently:
- A cool oxford-grey ground instead of cream.
- Green-black ink instead of black, and one green thread instead of an accent colour.
- A geometric sans with a true italic (Albert Sans), set precisely, for the house voice, beside a sturdy grotesque for the shop; neither is on the list above.
- Capitals only on woven labels; the wordmark is lower case.
- Numbers only for real sequences, such as gallery position, checkout sections and tracking.
- One planned motion, and no others.
- Plain retail copy (see §13).

## 4. Colour: the dye book

There are three token layers:

- **Named colours.** Another store swaps only these.
- **Roles.** These are what components reference.
- **Components.**

### 4.1 Named colours

Stitchford's palette (design/brand/palette.json; `src/theme/tokens.css` names each `--c-<name>`).
Staff can change each in Settings, Appearance, which refuses a palette that fails a pair of §4.3.

| Name | Hex | Use |
|---|---|---|
| Oxford | `#EEF0EE` | Page ground, with a 2–3% grain overlay; the phone's browser bar (`store.themeColor`) |
| Oxford deep | `#E1E5E2` | Sunk panels, image placeholders, the seamless backdrop of product images |
| Poplin | `#FBFCFB` | Surfaces: drawers, menus, inputs, order summary, text panels |
| Sky | `#D9E5F0` | Neck labels (woven labels), price tickets (swing tags), the tape, text selection; the S of the icon |
| Rule | `#D0D6D2` | Decorative hairlines only; the dots of marker paper |
| Pencil | `#78817C` | Control borders (inputs, sizes, swatches) |
| Ink | `#121816` | Text, icons, primary buttons, chosen states, the focus ring; the scrim and shadows, made transparent |
| Graphite | `#48514D` | Secondary text, captions, metadata |
| Madras green | `#1A6047` | The thread (the stitched edge), its text and small marks, "In stock" and "Delivered", the underlined word; the icon's upper half |
| Bengal red | `#A3261F` | Error text, Sale prices and the Sale nav item; never the thread |
| Marker paper | `#F3F5F2` | The working paper behind drawings, never behind text |
| Madras green deep | `#0D3226` | Inverse grounds: footer, the inverse band, the primary button's hover; the icon's lower half |
| Sprig | `#86C8A6` | On dark grounds: the thread, the underlined word and the focus ring; the large icon's stitches |

**Inverse-only tokens** (on madras green deep):
- Headings on dark `#F6F8F6`.
- Body text on dark `#D5E2DA`.
- Muted text on dark `#B4CBBF`.
- Small print on dark `#9DB7AA`.
- Field edges on dark `#6F9583`.
- Hairlines on dark `#2C5544`.

The brand palette also names madras green sunk `#09271D`, a recessed panel on the dark ground; nothing
uses one yet, so it is not a token.

### 4.2 Roles

| Role | Named colour |
|---|---|
| `ground` | Oxford |
| `surface` | Poplin |
| `surface-sunk` | Oxford deep |
| `tag` | Sky |
| `ink` | Ink |
| `ink-muted` | Graphite |
| `line` | Pencil |
| `hairline` | Rule |
| `thread` | Madras green |
| `thread-text` | Madras green: the thread's colour where it is text or a small mark (link hovers, "Only 2 left" and its corner, the letters on a drawing). Madras green reads at 6.5 : 1, so it is the thread itself; another store points it at a darker colour when its edge is too light for text (§15) |
| `positive` | Madras green |
| `negative`, `sale` | Bengal red |
| `chalk`, `chalk-inverse` | Madras green; sprig on dark grounds (the underlined word, §7) |
| `pattern-paper` | Marker paper |
| `inverse` | Madras green deep |
| `focus` | Ink, 2 px ring with a 2 px offset; sprig on inverse grounds |

### 4.3 Checked pairs (WCAG 2.2)

Ratios truncated to two decimals (palette.json). tests/unit/theme.test.ts checks every text role on the
ground and the surface, and the office checks the same pairs before it saves a palette.

**Text pairs:**

| Pair | Ratio | Level |
|---|---|---|
| Ink on oxford | 15.69 : 1 | AAA |
| Ink on poplin | 17.48 : 1 | AAA |
| Ink on sky | 14.05 : 1 | AAA |
| Graphite on oxford | 7.16 : 1 | AAA |
| Graphite on poplin | 7.97 : 1 | AAA |
| Graphite on sky | 6.41 : 1 | AA |
| Madras green on oxford | 6.52 : 1 | AA |
| Madras green on poplin | 7.27 : 1 | AAA |
| Bengal red on oxford | 6.42 : 1 | AA |
| Bengal red on poplin | 7.15 : 1 | AAA |
| Bengal red on sky (a Sale label) | 5.75 : 1 | AA |
| Poplin on ink (primary button) | 17.48 : 1 | AAA |
| Headings on dark, on madras green deep | 13.10 : 1 | AAA |
| Muted text on dark, on madras green deep | 8.14 : 1 | AAA |
| Small print on dark, on madras green deep | 6.51 : 1 | AA |
| Sprig on madras green deep | 7.21 : 1 | AAA |

**Non-text pairs:**

| Pair | Ratio | Rule |
|---|---|---|
| Pencil on oxford | 3.50 : 1 | Passes the 3 : 1 non-text minimum |
| Pencil on poplin | 3.90 : 1 | Passes |
| Ink on marker paper (measurement drawings) | 16.39 : 1 | Passes |
| Madras green on marker paper (their lines and letters) | 6.82 : 1 | Passes |
| Field edges on dark, on madras green deep | 4.19 : 1 | Passes |
| Rule on oxford | 1.28 : 1 | Never the only edge of a control |
| Marker paper on oxford | 1.04 : 1 | Drawings only, never behind text |

Colour is never the only signal:
- Swatches are named.
- Sold-out sizes are dashed and struck through, and say "Sold out".
- Low stock is said in words ("Only 2 left in M").
- Errors carry an icon and a sentence.
- Sale prices read "₹899, was ₹1,049". The "was" price is the lowest price the shirt was offered at in the 30 days before the reduction, never the MRP or a typed figure (STITCHFORD.md §5).

### 4.4 Intended proportion on a page

| Colour | Share |
|---|---|
| Oxford ground | about 56% |
| Product images | about 26% |
| Poplin | about 8% |
| Ink | about 7% |
| Sky | about 2% |
| Madras green | about 1% (the thread, a stitch, "In stock") |
| Bengal red | under 1% (Sale and errors only) |

### 4.5 Seasonal themes (internal, for campaigns and journal stories)

A campaign or a journal story may borrow a ground and a meta colour from its photographs. Shop pages, the bag and checkout never change.

- Only one season is live for customers at a time; it is currently **Winter 2026**.
- The theme names below are internal design tokens and never appear in customer copy.
- The grounds are light in every palette. With colours chosen in Settings, Appearance that could not be read on one (a dark look), the story is shown on the page background. The technical drawings of products are files in ink of their own: in a dark look they keep the light marker paper.

| Theme | Ground | Meta | Ratio |
|---|---|---|---|
| Winter theme (slate) | `#E3E7EB` | `#4E5D72` | 5.4 : 1 |
| Summer theme (sage) | `#E6E9E1` | `#55644F` | 5.2 : 1 |
| Festive theme (rust) | `#EFE7DF` | `#8A4325` | 5.9 : 1 |

The rust theme also uses caption `#6B5A4E` (5.4 : 1). On the canvas, the men's journal story uses it.

## 5. Typography: two voices, never more

| Role | Face | Licence | Used for |
|---|---|---|---|
| House voice | **Albert Sans** (variable, 100–900, with italic): 600 for display, h1, h2 and the product page's name; 500 for h3 and names on cards and lines; 400 for editorial text and the italic fabric line | OFL | Display, headings, product names, editorial text at 18 px and up, captions in italic. The wordmark is cut from its SemiBold |
| Shop voice | **Schibsted Grotesk**, 400 / 500 / 600, subsets `latin` and `latin-ext` (which carries ₹) | OFL | Navigation, **every price and amount**, sizes, forms, body text below 20 px, all UI |

Albert Sans is geometric, with level, square-cut crossbars (so one thread can cross the wordmark
from bar to bar) and open, plain terminals: exact without being cold, which suits shirts at ₹699 to
₹1,199 better than a luxury serif. Against it Schibsted Grotesk is upright and compact, so the
house and the shop still read as two voices without a serif (design/brand/type.md).

Settings, Appearance can choose another house face: Albert Sans, or the four serifs of the Reskin
board (Baskervville, Brygada 1918, Bona Nova, Castoro), which load only when chosen. The shop face
stays whichever is chosen.

**Faces set aside** because they now read as defaults: Inter, Poppins, Montserrat, Playfair Display, Cormorant, Instrument Serif, Fraunces and Space Grotesk.

### 5.1 Scale (px, desktop / phone; fluid between 390 and 1440 px)

| Token | Desktop | Phone | Face | Notes |
|---|---|---|---|---|
| display | 80 | 44 | Albert Sans 600 | Home and journal heroes only; line-height 1, tracking −0.025em |
| h1 | 56 | 34 | Albert Sans 600 | Collection, account, wishlist, confirmation, returns, 404; tracking −0.02em |
| product-name h1 | 44 | 30 | Albert Sans 600 | Product page; tracking −0.015em; the fabric line beneath in 400 italic, 24 / 16 |
| h2 | 36 | 28 | Albert Sans 600 | tracking −0.015em |
| h3 | 26 | 21 | Albert Sans 500 | tracking −0.01em |
| card name | 19 | 16 | Albert Sans 500 | tracking −0.005em; fabric line in 400 italic at 15 / 13 |
| editorial | 20 | 18 | Albert Sans 400 | line-height 1.6, 55–70 characters per line |
| body | 15 (16 for long reading) | 15 | Schibsted | line-height 1.55–1.6; 14 is allowed for dense UI |
| small / caption | 13 | 13 | Schibsted | |
| label | 11, caps | 10 | Schibsted 500 | tracking 0.09em; neck (woven) labels only |

In `tokens.css` the weights are `--fw-heading` (600), `--fw-name` (500) and `--fw-house` (400): every
rule that sets a house size sets its weight and tracking beside it.

### 5.2 House rules

- Sentence case everywhere. Capitals belong to neck (woven) labels only; the wordmark is lower case.
- A product name is always two lines: **the name in roman, the fabric in italic** beneath it. For example, *The Oxford Shirt* / *in Oxford cotton*.
- **Amounts are always set in Schibsted Grotesk.** Albert Sans has the rupee sign, but keeping every amount in one face keeps prices identical everywhere and the figure rules below true, and the serifs the office may choose instead have none. An amount in the owner's own words (a title, a heading, a story) is set in it by itself (`Typeset`, src/ui/Typeset), so "Shirts from ₹699" may be a heading. The shop's own headings need none: write "Your refund has been issued" and give the amount in body text.
- **Figures:**
  - Prices and totals use proportional lining figures, right-aligned in columns.
  - Tabular figures are used only on digit-only spans: sizes, quantities, measurements, order numbers, times.
  - In Schibsted Grotesk the tabular comma is as wide as a digit, so tabular prices print as "₹1 , 48 , 000".
- The house face never sets running text below 18 px. The grotesque never sets a headline. Small UI headings such as "Delivery" or "Size" are the one exception.
- Avoid stacked letter-spaced labels and decorative single italic words.

## 6. Layout, spacing, shape

**Grid:**
- 1440 px and wider: 12 columns, 24 px gutters, 64 px margins.
- Tablet: 8 columns, 32 px margins.
- Phone: 4 columns, 16 px gutters, 16 px margins.
- Fluid margins use `clamp(16px, 4.5vw, 64px)`. Content maximum width is 1440 px.

**Spacing:** 4, 8, 12, 16, 24, 32, 48, 64, 96, 120, 140. Major sections are 120 px apart on desktop and 64 px on phones.

**Image ratios and framing:**

| Use | Ratio |
|---|---|
| Product (cards, gallery, bag, wishlist and order lines) | 4 : 5, from 1600 × 2000 masters |
| Editorial portrait | 4 : 5 |
| Campaign | 3 : 2 |
| Phone hero | about 3 : 4 |

A shirt is about as wide as it is tall, so 4 : 5 shows it whole; Selvedge's 2 : 3 left empty backdrop
above and below (design/brand/imagery.md).

- **One product, one image set.** A photograph never stands for two different products.
- Grid and rail cards use the full-length image wherever one exists; waist-up crops and details go to the gallery.
- Alt text describes what is actually in the frame.

**Shape and grouping:**
- Corners are square. Only the swing tag (clipped corners) and swatch edges (pinked) are cut.
- **No card shadows.** Only drawers, dialogs and menus cast one: `0 24px 48px -24px`, ink at 50%, with a 1 px border.
- Group content with hairlines and spacing, not bordered boxes.
- Text always sits on a solid ground: never on marker paper or over busy photography.

**Texture:** the ground carries a 3% monochrome paper grain (a 256 px tiled PNG).

**Page frame:**
- Every shop page has the same header and the same full footer.
- Checkout and the payment screens use a reduced header (wordmark, "Back to bag", "Secure checkout", help number) and a compact footer.

## 7. Signature details: the finishing

Stitchford keeps every detail, its component and its rules (design/brand/motifs.md). What is its own is
the colour, the label text and, in three details, the drawing.

| Detail | What it is | Allowed on | Never |
|---|---|---|---|
| **The stitched edge** (the selvedge edge) | 5 px band, top to bottom: 1 px ink, 2 px poplin, a row of stitches 1 px thick in madras green (12 px on, 6 px off, repeated from the left), 1 px poplin: a garment's edge finished with topstitching. Inverse: a light line over sprig stitches. When something is added to the bag the row is sewn along the drawer's edge from left to right (320 ms). | Top of every page, the leading edge of drawers and menus, the top of the footer | As a section divider, under headings, or in a second colour |
| **The neck label** (woven label) | Sky twill (135° hairline weave), folded ends (3 px inset shade), 11 px ink caps, like the label inside a collar. Labels in use: New season, Bestseller, Low stock, Sale (red text), Made in India. | Product cards (one at most), the product page, the bag | Slogans, buttons, offers |
| **The fabric swatch** | A *photographed* cut of the fabric with a pinked (zigzag) lower edge, named beneath, as in a swatch book; at true scale, so a stripe shows its real width | Colour choice, "Shop by fabric" | Unnamed colour dots on the product page |
| **The care label** | Narrow poplin label: composition, origin, ISO care symbols (each with a text name), style code, the wordmark | Once, in the product page's "Fabric and care" section | Anywhere else |
| **The price ticket** (swing tag) | Sky, clipped top corners, punched hole, a string | A price change in the bag (the boards add gift cards; Stitchford sells none) | Ordinary product cards |
| **The underlined word** (hand mark) | A row of stitches under one word: two lengths of thread to one of gap, at least 2 px thick, a whole number of stitches, passing behind the tail of a letter that hangs below the line; madras green on light grounds, sprig on dark. A pull quote carries the same row down its side. | One per screen at most, editorial moments only: the home headline, a pull quote | Product, bag or checkout pages; anywhere it could be taken for a link |
| **Marker paper** (working paper) | The cutting room's lay plan: a dot every centimetre, in rule grey on marker paper | Drawings: the size guide, technical flats, empty states, 404 | Behind any text |
| **Technical flat** | Line drawing of the garment with A chest, B length, C sleeve, D shoulder | Product gallery (last frame), size guide | Decoration |
| **Order summary** (internally "the docket") | Ruled rows, a perforation before the total, the total with "Includes GST of ₹…" beneath. Customers only ever see "Order summary"; the order number first appears on the confirmation. | Bag, checkout, confirmation, payment screens | Product cards |
| **Tape measure** | A real scale on sky with ticks every 10 and every 50; the size guide reads the chest in inches | Collection progress ("Showing 6 of 18 items"), size guide | Spinners, decorative dividers |
| **Informing captions** | What the frame shows, then (once there are models) height, chest and size ("Rohan is 5 ft 10 in (178 cm) with a 96 cm chest and wears 40 (M)"), then the credit. An illustration says it is one. | Every editorial and product image | Numbering images that are not a real sequence |
| **The inverse band** | On madras green deep: three plain facts about the clothes, with one drawing on marker paper beside them | Home, About | Product, bag, checkout |

**The thread on the clothes.** The green thread is meant to be on the product too: the neck label's
stitches, one short row inside the hem and, on shirts, the cuff button. Until production does it, no
customer copy mentions it.

**Production notes for the build:**
- Swatches should be photographed from the real shirtings at the same scale and light.
- The neck label's twill should be scanned from a real woven label.
- Built: the stitched edge, the neck label, the price ticket and the tape take their colours from the tokens; the underlined word (`src/ui/ChalkUnderline`) and the marker paper's dot grid are drawn. The inverse band stands on the home page with three facts true of every item (edited in Site, Home page) and, on its marker paper, the lay plan of a shirt's pieces in pencil, nested so that no two pieces meet (`src/ui/LayPlan`, geometry in `src/lib/drawings/lay-plan.ts`). The 404 draws a collar and its band as cut pieces with a loose button (`src/ui/NotFoundBody`). The tape lies across the chest at A in the size guide drawer and on the help page's How to measure (`src/lib/drawings/shirt-flat.ts`). Still to do: pieces nested on the marker paper in empty states (the grid alone stands in), the care label's extra rows (collar and point length, cuff, fit with the chest per size: the catalogue holds the fit line and measurements, the label lists composition, origin and care) and captions with models.

## 8. Components

The Components board on the canvas is the reference; build from it.

- **Header:**
  - Selvedge edge.
  - A single static announcement line (no carousel). Currently the money rules, as facts: "Free delivery on orders of ₹999 or more, and free returns within 15 days.", followed by "Delivery and returns" (the boards' line was a Diwali cut-off with "Book a fitting" and "Gift wrapping is complimentary."; Stitchford has no gifting season, no fittings and no gift wrap, STITCHFORD.md §5 and §8).
  - Header row: the Women / Men switch on the left, the wordmark in the centre. On the right: a Search button with a visible label, Account, Wishlist and a filled "Bag (2)".
  - The wordmark is the drawing (src/ui/Wordmark): 27 px tall from 1080 px, 21 px below (18 px on the narrowest phones), in a 44 px target; inside the link home, which is named "Stitchford, home". The footer, the office header, the checkout header, the invoice and the care label draw it too (never under 18 px).
  - With one side open, Search takes the switch's place at the start of the header row, 200 px wide, and Account, Wishlist and Bag stay at the end. The wordmark does not move.
  - The navigation row below is opaque. The current section is underlined with the thread (madras green) and carries `aria-current`. Sale is the last item, in bengal red.
  - **The boards' navigation** (drawn for Tenter, a clothing shop for women and men): a row for each side, from New in to Sale, with the clothing categories, Fabrics and Journal between.
  - **Stitchford's nav (the only one):** New in, Oxford shirts, Linen shirts, Cuban collar shirts, Formal shirts, Denim shirts, Fabrics, Journal, Sale (STITCHFORD.md §4.1).
- **Women / Men switch** (Tenter only; Stitchford has none):
  - Shown only while both sides are open: never as a single segment.
  - A two-segment control (`role=group`, `aria-pressed`). It scopes the menu, home campaign and collections.
  - The choice is remembered.
  - Search, Wishlist and the bag span both sides; unisex items appear in both.
  - On phones it sits under the header on home and at the top of the menu, while both sides are open.
- **Mega menu:**
  - Opens on hover after a short delay, and on click, Enter or Space via a separate chevron button. Closes with Esc.
  - Columns: the category's sub-types, Shop by fabric, services, and one feature tile.
- **Search:**
  - A dialog with the field focused and the query kept.
  - Suggestions, a Fabrics group, and results across the sides that are open.
  - "See all 7 results".
  - A no-results state with a spelling hint, popular searches and a line about asking us, with a WhatsApp link (the boards' "client advisor" is not a role Stitchford has, STITCHFORD.md §8).
- **Product card:** exactly two variants.

  | Variant | Name / fabric line | Wishlist button | Where |
  |---|---|---|---|
  | Full | 19 / 15 px (16 / 13 below 768 px) | 44 px, top right | Desktop |
  | Compact | 16 / 13 px | 44 px | Phone |

  Both have:
  - A 4 : 5 image, with at most one neck (woven) label at the top left.
  - Price at the left and the colour count at the right.
  - Once customers have reviewed it, one madras-green star, the average and the count: "4.6 (12)".
  - An optional stock line in words.
- **Filters (collection):**
  - Toolbar: Size, Colour, Fabric, Price, Sale, Sort.
  - Applied chips with "Clear all". Filters always agree with the grid shown.
  - On phones: a sticky "Filter and sort (1)" button that opens a sheet with sort, size, colour, fabric, price bands, a "Sale only" switch, and "Show 6 items".
- **Size selector:**
  - Buttons, not a dropdown, with the size guide link beside them, and a conversion line beneath ("M (40) fits a chest of 38½ to 40 in (98 to 102 cm)."; before a size is chosen, "Sizes S (38) to 3XL (48) fit a chest of 36½ to 48 in.").
  - Low stock: "Only 2 left". Sold out: dashed and struck, with "Notify me" (no account needed).
  - "Add to bag" is always a filled button. Pressed without a size, it shows "Please choose a size." by the size legend and moves focus there; with a sold-out size chosen, "Sold out. Please choose another size."
- **Delivery check** (product page): PIN code, the dated promise ("Arrives Thursday 29 October."), then express eligibility while express is switched on, or the free-delivery rule ("Free delivery on orders of ₹999 or more.") while it is off, returns and "Chat with us on WhatsApp" (no alterations line: Stitchford offers none, STITCHFORD.md §8).
- **Buttons:**
  - Primary: ink fill, 52–56 px tall, one per view.
  - Secondary: pencil or ink outline, 44–48 px.
  - Primary hover: the fill deepens to madras green deep, and the label is underlined.
  - Text links are always underlined, except in footer link lists.
  - Actions are `<button>`; navigation is `<a>`.
- **Fields:**
  - Label above, never placeholder-only. Helper text below, and an explanation for sensitive fields (mobile number).
  - Errors: bengal-red border, an icon and a specific sentence ("Enter a 6-digit PIN code, for example 400050").
  - Correct `autocomplete` and `inputmode` attributes.
- **Accordions** (product details): vertical, never tabs. The first section is open.
- **Reviews** (src/ui/Reviews, src/ui/Stars; Stitchford only, STITCHFORD.md §7): nothing at all until a review is published.
  - Under the price: five stars in madras green, the average and the count, one link to the reviews.
  - Below the product: "Customer reviews" with the average in large figures, what customers say of the fit once three have said, and a line on how reviews are published; beside it the newest five, ruled by hairlines, and "Show more reviews".
  - Each review: its stars, "Meera I.", the city and "Verified buyer"; the title and the words as written; the date, the colour, the size and the fit. Never a photograph, a badge or a chart of the ratings.
  - Stars are drawn for the eye; the rating is always in words too ("Rated 4.6 out of 5 from 12 reviews").
- **Messages:** a madras-green success panel (`role=status`); a toast "Added to your bag". Empty states put the text on poplin, with marker paper only behind the drawing.
- **Icons:** 1.3 px strokes on a 20 px grid, square ends, beside a word in the header. Set: search, account, wishlist (heart), bag, size guide, delivery, returns, secure, filter (the boards' alterations, repairs and fitting icons stay in the set as scissors, needle and calendar, but nothing in Stitchford offers those services).

## 9. Page blueprints

- **Home** (design/brand/mock-desktop.png and mock-phone.png show it as built; it does not follow the Home board):
  - The photograph beside the headline: a 4 : 5 frame in the first column from 768 px, across the page in a slightly wide frame (1 : 1.08) right under the header on phones, captioned with what it shows and its photographer. It names no product until it shows one of the shop's own (STITCHFORD.md §2.7).
  - Beside it: the neck label "Made in India", "Shirts for every occasion" with "every" underlined, a short paragraph (the fabrics, where to wear them, the sizes), "Shop new arrivals" and "Size guide".
  - New in: the three newest products, under the words in the second column from 1080 px, under both before; fewer leave no column empty.
  - "Shop by category": a typographic index with counts, the photograph of one product beside it from 768 px.
  - Featured fabric: one fabric chosen in the office (the first with products on sale otherwise), its swatch, its own words from the catalogue, where it is woven, its weight, what it is used for, and its products one link away.
  - "Why choose Stitchford" on the inverse band (§7): three plain facts and the marker paper for its drawing.
  - "Shop with confidence": delivery and returns as the settings have them (the facts word themselves at ₹0), each opening its help page, and size assistance with the WhatsApp link.
  - "From the journal": the newest guide leads, the others beside it.
  - Not in Stitchford: the campaign band of the boards, the inverse atelier band, "Diwali gifts" and gift cards (STITCHFORD.md §5, §8).
- **Collection:**
  - Breadcrumb, H1 with count.
  - Filter toolbar and applied chips.
  - Three-column grid of full cards, with one full-width "shop the look" row on the standard ground. Where a row would otherwise be short, the boards fill the slot with an editorial tile ("Fittings at the atelier"); Stitchford offers no fittings (STITCHFORD.md §8), so a short last row stays short.
  - A rail never leaves an empty column: with fewer cards than columns the heading takes the free columns, as New in does; one card takes New in's single form or two halves; an odd count in two columns puts the first card across both in a 3 : 2 frame (SIDES.md §7.1). A collection grid is a listing: its rows are not reshaped (and Stitchford has no fittings tile).
  - "Load more" with a tape-measure progress bar. No infinite scroll.
- **Product:**
  - Breadcrumb.
  - Gallery: front, back, the collar and the cuff close up, then the technical flat (the board adds a full-length frame and a film tile, which wait for photography of shirts on the body).
  - Sticky buy box:
    - name and fabric;
    - price and "Inclusive of all taxes" (the board adds "No-cost EMI from ₹11,417 a month"; Stitchford offers no EMI);
    - rating, once there are reviews;
    - named colours;
    - size buttons with the conversion line and the guide;
    - "Add to bag" and "Add to wishlist";
    - the PIN delivery check;
    - "Made in India".
  - Accordions: Description, Fabric & care (care label), Size & fit, Delivery & returns, and Product details (country of origin, marketer and address, MRP inclusive of all taxes, net quantity, style code, customer care).
  - Then "Complete the look" and "You may also like".
  - A rail never leaves an empty column: with fewer cards than columns the heading takes the free columns, as New in does; one card takes New in's single form or two halves; an odd count in two columns puts the first card across both in a 3 : 2 frame (SIDES.md §7.1). A collection grid is a listing: its rows are not reshaped (and Stitchford has no fittings tile).
- **Size guide drawer:** cm / in switch, the shirt chart with each size's chest in inches, garment measurements linked to the flat drawing, a size finder (STITCHFORD.md §4.4), how to measure, and a link to WhatsApp ("Chat with us on WhatsApp"; the boards' video fitting is not offered, STITCHFORD.md §8).
- **Bag drawer:**
  - "Added to your bag", then the order summary with quantity controls, the delivery row (Free, or ₹79 below ₹999 of shirts) with its date, total and GST, and while delivery costs something, "Add ₹150 more for free delivery." in a polite live region (the board's gift wrap option is not offered in Stitchford).
  - "Go to checkout", plus "Pay with UPI" when the total is within the UPI limit.
  - "Free returns within 15 days, with doorstep pickup".
- **Checkout** (one page, three numbered sections):
  1. Contact: mobile first, email, unticked WhatsApp and newsletter consent, "Sign in".
  2. Delivery: Indian address with PIN autofill, GSTIN option, Standard (free from ₹999 of shirts, ₹79 below), and Express (₹149) only while the office has switched it on (it starts off in Stitchford).
  3. Payment: UPI, card, net banking, cash on delivery with its fee stated (₹49; shown disabled, with its limit, above ₹3,000 of shirts and delivery). Choosing cash on delivery adds a "Cash on delivery fee" row to the order summary. The board's EMI option is not offered in Stitchford.

  The button reads "Pay ₹2,198". The order summary sits alongside.
- **Payment screens:** approve in your UPI app (with countdown), scan a QR code, choose an EMI plan (Tenter only: Stitchford offers no EMI), confirming your payment, and payment failed (with "You have not been charged").
- **Order confirmation:** "Thank you, Ananya", the order number, delivery date, address, payment, order summary, what happens next, "Track your order", and the GST invoice.
- **Sign in:** mobile number and a 6-digit one-time code; an email address and a code as the alternative (STITCHFORD.md §4.7); "Continue as a guest".
- **Wishlist:** cards with size and "Add to bag", "Notify me" for sold-out sizes, "Share your wishlist" (not built yet; when it is, it shares the shirts on sale only), then "You may also like". Shirts that can no longer be ordered sit below the cards in a quiet "No longer available" group (SIDES.md §14).
- **Account:**
  - Orders & returns first. Tracking shows the date, progress, carrier and AWB, history, contents and actions.
  - The refund status.
  - Earlier orders with "Download GST invoice". "Return" appears only inside the return window (15 days in Stitchford). The boards' "Book a repair" outside it, and their Fittings and repairs section, are not in Stitchford, which offers neither (STITCHFORD.md §8).
- **Return request:** choose items and reason, refund or exchange, a doorstep pickup date, and where the refund goes.
- **404:** "Page not found", search, and four routes back.
- **Closed-side page** (Tenter only; in Stitchford every /women address is the ordinary 404) (an old link to the side that is off, SIDES.md §10.4): the 404 layout, with status 404, "This page is not available", "We are not selling men's clothing at present. Orders already placed are delivered, returned and repaired as usual.", search, and four routes: Shop women's clothing, Gift cards, Track an order, Contact client services (Stitchford's 404 offers New in, the first category with items, Track an order and Contact customer care).
- **Journal:** in the rust theme. Full-bleed hero, title and byline, editorial text at 20 px with a drop cap, a pull quote with a row of stitches down its side, captioned images, "Shop the story" (with "Add all three to bag") and "Read next".
  - On the index the tiles' photographs stay shorter than the lead's: square for three tiles, 3 : 2 for two (SIDES.md §11.1).
- **Phone:**
  - Menu with categories first, the switch (while both sides are open), Wishlist, Track an order and WhatsApp.
  - Two-column grid with a sticky filter button and the filter sheet.
  - Product page with thumbnails (not dots) and a sticky bar with Wishlist and Add to bag.
  - Full-screen bag with "Pay with UPI".
  - Single-column checkout with a collapsible order summary.
  - All targets at least 44 px.

## 10. Motion

There is one signature moment. When something is added to the bag, the drawer slides in (240 ms) and **the thread runs along its edge** (320 ms), like a seam being sewn.

Everything else:
- Fades or slides between 120 and 240 ms; exits are shorter than entrances.
- Easing is `cubic-bezier(.2, 0, 0, 1)`.
- No scroll-triggered text reveals, parallax, scroll-jacking, preloaders, auto-advancing carousels or custom cursors.

`prefers-reduced-motion`: drawers appear without sliding and the thread is already drawn.

## 11. Accessibility checklist

- Text 4.5 : 1, large text 3 : 1, borders and controls 3 : 1.
- Focus ring 2 px with an offset, never hidden by sticky bars (`scroll-padding`).
- Targets at least 44 px; 24 px is the hard minimum.
- Real `button`, `a`, `input` and `label` elements. Size and colour pickers expose pressed or selected states. Dialogs are modal with Esc to close.
- Alt text describes the garment, colour and view. Decorative images use `alt=""`.
- Care symbols carry text names.
- Nothing is shown on hover only.
- Video has a play control and no autoplay with sound. Carousels never auto-advance.
- Reflows at 320 px.

## 12. India commerce conventions

**Money:**
- ₹ directly before the number, Indian digit grouping (₹68,500; ₹1,48,000), no paise.
- Never "Rs.", "INR 68,500" or "$" in the interface.
- Prices are inclusive of GST:
  - "Inclusive of all taxes" sits under the product price.
  - Totals carry "Includes GST of ₹…" instead of a tax row.
  - Garments above ₹2,500 a piece carry 18% GST (slabs as revised on 22 September 2025). The mockup figures include it.

**Payments:**
- UPI first (Google Pay, PhonePe, Paytm or a UPI ID; QR on desktop).
- Credit and debit cards (RuPay, Visa, Mastercard, American Express) with OTP and tokenised saved cards.
- Net banking.
- No EMI in Stitchford (STITCHFORD.md §5); the boards show no-cost EMI on select credit cards.
- UPI is capped at ₹1,00,000 per transaction, so the bag shows "Pay with UPI" only within that limit.
- Cash on delivery in Stitchford: for orders up to ₹3,000 (the shirts after any discount and the delivery, not its own fee), with a ₹49 fee; shown but disabled, with the limit, above it. Both are the owner's to change in the office (STITCHFORD.md §5).
- Never Apple Pay or PayPal.

**Address and contact:**
- Mobile number (+91, 10 digits) first.
- PIN code (6 digits) fills the city and state.
- Fields: flat, house no. and building; street and area; landmark (optional); state from a list.
- Optional GSTIN for a business invoice.

**Delivery and returns (Stitchford: STITCHFORD.md §5):**
- A dated promise by PIN code. Standard orders leave the next working day.
- Standard delivery free when the shirts, after any discount, come to ₹999 or more; ₹79 below. The bag says how much more makes it free.
- Express next day in metro cities (₹149, order by 1 pm) only while it is switched on in the office; it starts off, and while it is off nothing offers or promises it.
- The delivery and cash on delivery fees include GST at the goods' rate (5% for shirts) and are rows of their own on the invoice.
- A delivery code shared with the courier at handover.
- Free returns within 15 days with doorstep pickup, and free size exchanges. A return refunds the items, not the delivery or cash on delivery fee, unless the item was faulty, not as described or the wrong one (then staff refund the fees too, by hand); a cancelled order is refunded in full. Where pickup is not available, the customer self-ships and is reimbursed.
- "Download GST invoice" on every order.

**Sizes:**
- Women XS–XL = UK and India 6–14 = EU 34–42 (Tenter).
- Men's coats by chest in inches (36–46) (Tenter).
- **Stitchford:** one shirt system, S, M, L, XL, XXL, 3XL, each with the chest in inches it is named for: S (38), M (40), L (42), XL (44), XXL (46), 3XL (48); the chart in STITCHFORD.md §4.4, editable in the office.
- Model heights in feet and inches, with cm in brackets.

**Customer care** (the boards' "Client services"):
- Phone, WhatsApp and email with hours in IST.
- The boards' fittings at the Mumbai atelier or by video are not offered in Stitchford, which has no atelier and offers no fittings, alterations or repairs (STITCHFORD.md §8). Returns sent by courier go to the registered office.

**Legal** (Consumer Protection (E-Commerce) Rules 2020 and Legal Metrology):
- The footer carries the seller's legal name, registered address, GSTIN and a Grievance Officer with contact details.
- Every product page gives country of origin, marketer name and address, MRP inclusive of all taxes, net quantity and customer care contact.
- Marketing consent (email and WhatsApp) is always opt-in and never pre-ticked (DPDP Act 2023).

**Season:**
- The canvas is dated late October 2026, in the run-up to Diwali (8 November).
- The announcement line states the money rules (free delivery from ₹999, 15-day returns) as facts. Stitchford has no gifting band (STITCHFORD.md §8).

## 13. Voice and copy

**Rules for every word a customer reads:**
- **Stitchford's voice is professional menswear retail** (design/brand/voice.md: the standard, preferred terms, lengths, approved lines and examples). Clear, confident, courteous and brief, like the website of an established clothing company. The product or the benefit first, then facts a buyer can check (fabric, fit, price, delivery date, returns).
- **Say what the shop offers, never what it leaves out.** No "we only make", "nothing else", "nothing in between". A limit appears only where a customer needs it to decide.
- **Words for the whole range say "item", "product", "style" or "order".** "Shirt" is for shirts: their collections, product pages, size chart and guides. A new product type must never make a page untrue.
- **Labels name things; they never describe the interface.** No "S selected", "choose one", "Size · 1", "letter sizes", "click here".
- **No internal names in customer copy:** docket, chapter, slot, token, variant, component.
- **No template variables:** stand-ins are realistic and listed in §16.
- **No mannered or invented phrasing:** no slogans, jokes, wordplay, understatement, asides, poetic remarks, chatty fillers ("at the moment", "just now") or odd yardsticks ("thick enough to wear without a vest"). No contractions.
- **No "A · B · C" strings.** Write a phrase ("Order SF-0396, placed 21 October"). Breadcrumbs use "/".
- **Benefits backed by facts:** "Lightweight cotton-linen for warm, humid days", not "luxuriously soft" and not a yarn count. Weights, weaves and yarns belong under Fabric & care and on the fabric pages.
- **Full-scope links:** "Shop Oxford shirts", not "Shop now".
- **Policies in standard terms, near the decision:** "Free returns within 15 days, with doorstep pickup."
- **Offers are stated once, with their condition,** never as a countdown or a nudge; low stock is a fact ("Only 2 left in M"), never "selling fast" or a timer.
- **Spelling and formats:** British-Indian spelling, dates in words ("Thursday 29 October", with the year for a day of another year: "Thursday 29 October 2026"), times as "10 am".
- **The journal gives advice** in the same professional voice: practical, well organised, no anecdotes or literary asides.
- **Copy to avoid:** "Elevate", "timeless", "curated", "premium", "must-have", "steal", "hurry", exclamation marks, emoji, capitals for emphasis, slang, discount-led newsletter pitches.
- **Side words:** labels that only told the sides apart drop the side's name when one side is open; words that describe the clothes keep it; the closed side is never named except on the closed-side page (SIDES.md §3). Stitchford names no women anywhere and never pairs "women and men" (STITCHFORD.md §3.7).

**Glossary (one term per concept):**

| Concept | Use | Never |
|---|---|---|
| Shopping bag | Bag; "Bag (2)" | basket, cart, "Bag 2" |
| Saved products | Wishlist; "Add to wishlist"; "Move to wishlist" | Saved, Save for later |
| Count | items ("24 items", "Showing 6 of 18 items") | pieces (editorial prose only) |
| Material, everywhere a customer reads | Fabric; "Fabrics", "Shop by fabric", "Fabric & care" | cloth, Cloth library |
| Sending an order | dispatched ("Dispatched with Delhivery") | shipped, leaves us |
| The code the courier asks for | delivery code | one-time code (that one signs a customer in) |
| How long a customer has to return | return window | return period |
| Collecting a return | doorstep pickup | collected from your door |
| Money back | refunded to your original payment method | the way you paid |
| Discounted goods | Sale | Archive sale, Reduced |
| No charge | Free, in price cells and in prose ("Free delivery on orders of ₹999 or more.") | Complimentary (STITCHFORD.md §8) |
| Out of stock | Sold out, with "Notify me" | Tell me when |
| Low stock | "Only 2 left in M"; label "Low stock" | Last pieces |
| Order identifier | "Order SF-0419"; "Order summary" | Docket |
| Product rails | Complete the look; You may also like; Shop the story | Wear it with, Other shirts to consider |
| Category index | Shop by category | The wardrobe |
| Search | Search | Search shirts, cloth… |
| Sending goods | Delivery, arrives | Shipping |
| Account | Sign in, Create an account, Continue as a guest | Log in (mixed) |
| A piece that cannot be ordered at all (side off, archived) | "No longer available" (heading); "This item is no longer available." (sentence) | Unavailable, Discontinued, Out of stock (stock is "Sold out") |

## 14. Imagery direction

Stitchford's brief is design/brand/imagery.md. In short:

- **The shirt is the colour.** Backdrops are quiet and neutral so a sky Oxford, an olive linen or a pink stripe reads true on a phone. The brand green never fills a background.
- **Format:** 4 : 5 portrait, masters 1600 × 2000 (the same file works as an Instagram portrait post); `next/image` gets the master's width and height and serves smaller files.
- **Backdrop:** seamless paper in oxford deep `#E1E5E2`, falling off about 3–4% towards the lower right; no texture, floor line or props. Never white (white shirts disappear), never the page ground, never the brand green, never a colour per product.
- **Light:** one large soft source from the upper left (about 10 o'clock), fill about 1.5 stops under it from the right, a soft contact shadow below and to the right; no rim light, flash or vignette.
- **Crop and scale:** a flat-lay from directly above, collar buttoned, placket straight, sleeves angled about 15° out. Collar top at 9–11% of the frame, hem at 88–92%. Every shirt at one scale, so a boxy Cuban collar and a long office shirt compare honestly.
- **Shots per product:** front, back, the collar and the cuff close up, then the technical flat; once photographed, also on the body (chin to mid-thigh) and the fabric up close.
- **Rules:** one product, one image set, checked against the garment (collar, pocket count, buttons, cuff, colour), not the file name; colour accuracy over mood: each colourway matches its swatch.
- **Until photography:** the generated flat-lays (`scripts/shirtgen`, STITCHFORD.md §4.5) follow this brief: one flat colour per colourway with a soft cylindrical shade and a fine grain, visible topstitching, four-hole buttons, patterns at true scale. No people, hands, mannequins, hangers, logos or text.
- **The home page's photograph:** one person wearing the clothes well, waist up, relaxed, against a plain pale wall in natural light, the shirt the largest area of colour in the frame; the headline beside it on desktops and below it on phones, never on the photograph (design/brand/imagery.md).
- **House grade** (for the photographs to come): neutral white balance, desaturate about 5%, lift blacks to about 3%, a gentle highlight roll-off and a fine luminance grain (σ ≈ 1%).
- **Alt text and captions:** alt text says what is in the frame ("The Oxford Shirt in sky, laid flat, seen from the front"); captions give what the frame shows, then the model's height, chest and size once there are models, then the credit; an illustration says it is one.
- **Stand-in images:** the product images and fabric swatches are generated (credit "Stitchford" in `src/data/images.json`, never credited as photographs); their captions say they are illustrations. The editorial photographs are free-licence Pexels photographs of people, shirts and shirt fabric, without logos or text (`public/images/editorial`: folded shirts on shelves beside About's "Our range", and the journal guides' opening photographs: a turned-back double cuff being fastened, linen shirts on shaped hangers, shirting close up with a button and buttonhole). `scripts/images/grade.mjs` downloads each at a pinned width, crops it to its slot (4 : 5 at 1600 × 2000 upright, 3 : 2 wide) and gives it the house grade above, with a gentle lean towards ink in the shadows and sky in the light parts; `src/data/images.json` keeps each one's alt text, photographer, source page and licence. Their captions end "Photograph by …" and /credits lists them. The drawings (the shirt with the tape, the lay plan, the 404's pieces) are the store's own and carry no note.

## 15. Re-skinning for another store

Change these layers. Everything else stays. Stitchford is the worked example: Tenter's build, re-skinned for a shirt brand (design/brand, STITCHFORD.md §2).

1. **Dye book:** swap the named colours, keeping the roles (`src/theme/tokens.css`; Stitchford renamed them after its own palette). Check the pairs in §4.3 again: tests/unit/theme.test.ts fails a pair that is too faint, and `store.themeColor` must equal the ground.
2. **House voice:** swap the display typeface (`src/theme/fonts.ts`, `faces.ts`), and keep amounts in the interface face. The interface face stays.
3. **Motif set:** borrow each slot from how that product is made and sold.
4. **Wordmark and mark:** draw the wordmark in `src/theme/logo.ts` (or set its `path` to null for a wordmark set as text, spaced by `--tracking-wordmark`), put the mark in `design/brand/logo-mark.svg` and a share image in `design/brand/share.svg`, and run `node scripts/brand/icons.mjs` for the favicon, the app icons and the share image.

| Slot | Clothing (Tenter, Selvedge's own) | Shirts (Stitchford) | Ceramics (Fettle) | Skincare (Stillroom) | Coffee (Chaff) |
|---|---|---|---|---|---|
| Signature edge | Selvedge, madder thread | Cuff edge, madras-green thread | Glaze line, celadon | Batch line, amber | Roast line, cherry |
| Fact label | Woven label, manila | Neck label, sky | Impressed maker's seal | Printed batch label | Ink-stamped lot |
| Variant picker | Fabric swatch, pinked | Shirting swatch, pinked | Glaze test tile | Scent vial | Roast scale |
| Spec card | Care label | Fit and fabric card | Clay & firing card | Ingredient card | Cupping card |
| Hand mark | Tailor's chalk | Running stitch | Underglaze pencil | Botanical pencil | Grease pencil |
| Working paper | Dot-and-cross paper | Marker paper | Kiln-shelf grid | Lab notebook grid | Cupping form |
| Measure | Tape measure | Tape measure (chest) | Ruler | Measuring cylinder | Scale in grams |
| House voice | Baskervville | Albert Sans | Brygada 1918 | Bona Nova | Castoro |

Tenter's palette, for the record: chambray `#F0F1F3` ground, calico `#F7F6F2` surfaces, manila `#E7DCC3` tags, indigo `#1A2238` ink, washed indigo `#4A5470` muted, thread `#77809A` lines, madder `#A3302A` for the thread, Sale and errors, loden `#3B5A45` for "In stock", chalk blue `#2F4A8A` and weld `#C9A13B` for the chalk mark, indigo deep `#121829` for the footer.

**Palettes for the three examples** (each checked: ink 12.6 : 1 or better, muted text 6 : 1 or better, borders 3.1 : 1 or better):

| Store | Grounds | Ink | Lines | Tag |
|---|---|---|---|---|
| Ceramics | slip `#E9E6E0`, bisque `#F6F4F0` | tenmoku `#2B211C`, muted `#5E5249` | line `#857A70`, thread celadon `#5F7F6E` | kraft `#D9C9AC` |
| Skincare | plaster `#EAEBE6`, linen `#F7F7F3` | bottle `#17261F`, muted `#4D5A52` | line `#7D877F`, thread amber `#A8641C` | label `#E6DEC8` |
| Coffee | steam `#E6E9E8`, cup `#F6F7F6` | roast `#24160F`, muted `#5C4A3F` | line `#837A73`, thread cherry `#B23A2E` | kraft `#D9C4A0` |

Example prices on the canvas, in rupees:
- Ring Vase ₹6,800.
- Face Oil No. 3 at ₹3,400 for 30 ml and ₹9,200 for 100 ml.
- Huila coffee at ₹950 for 250 g.

## 16. Stand-in content to replace

**Brand (STITCHFORD.md §2):**
- The wordmark, the mark, the palette, the typefaces and the motifs are the chosen design, not stand-ins.
- The green thread on the clothes (§7): never mentioned to customers until production does it.
- The share image's line, "Menswear, made in India", holds while every item is made in India; change `design/brand/share.svg` with it.

**Products, prices and policies:**
- Every product name, price, colour, size range, fabric fact and garment measurement: the 10 shirts in 28 colourways of STITCHFORD.md §4.2, from ₹699 to ₹1,199, and the two off-catalogue shirts in Ananya Rao's order SF-0371. The product images and swatches are generated illustrations (§14).
- The size chart (STITCHFORD.md §4.4): the chest each size fits steps 5 cm, so a regular shirt gives 5 to 9 cm of room and a Cuban collar shirt 9 to 13 cm in every size, as the size guide, the fit guide and each product's size note say in plain words. The owner's pattern maker confirms the figures; a regraded chart needs those words changed with it.
- The money rules of STITCHFORD.md §5 (free delivery threshold, delivery and cash-on-delivery fees and limits, the return window), the express price and cut-off times; all are editable in the office.
- The Chambray Shirt's sale (₹899, was ₹1,049) and the record the seed writes for it: offered at ₹1,049 for eleven weeks and at ₹899 for the last two. A real shop's record starts with its first published shirt, so take the shirt off sale, or replace it, before launch: a "was" price must be a price the shop really offered.
- The sample offer and code (STITCHFORD.md §6): pause or change them in the office before launch. The sample reviews (§7) are loaded on a developer's computer only.

**Company details:**
- Seller name: Stitchford Clothing Private Limited.
- Who makes the shirts: every product page declares the seller as "Manufactured and marketed by", at its registered office, and the terms say "We manufacture the clothing offered on this website". If a contract maker makes them, the page names that maker and its address as the manufacturer and the seller as the marketer (Legal Metrology (Packaged Commodities) Rules, 2011, rule 6), and the terms follow.
- Address: 14 Rampart Row, Kala Ghoda, Mumbai, Maharashtra 400001.
- GSTIN: 27ABCDE1234F1Z5.
- Grievance Officer: Rohan Desai, grievance@stitchford.com, +91 22 6900 0419.
- Customer care: care@stitchford.com, +91 22 6900 0418, and WhatsApp on the same number.
- UPI ID: stitchford@icici.
- The office's name, "Stitchford office", and the names of the cookies and browser storage the shop keeps (`stitchford_session`, `stitchford_pin`, `stitchford_staff`; the cookie policy lists them).
- About names no city of making, no workshop and no founders (none is known), and quotes no prices. The inverse band's three facts are true of the starting catalogue. The journal's fabric guide repeats the catalogue's fabric weights and blend. The atelier, its address and its pages are gone.
- The editorial photographs: free-licence Pexels photographs by Thirdman, Magda Ehlers, Pew Nguyen, Caleb Oquendo and Marek Ruczaj (`scripts/images/manifest.json`), credited on /credits and under each photograph, until the shop's own photographs replace them (STITCHFORD.md §4.5). None shows Stitchford's own shirts: the fit guide's shows a double cuff, which Stitchford does not make, and its alt text says so.

**Sample people:**
- Customers: Ananya Rao (Bandra West, Mumbai) and Kabir Mehta (Panchsheel Park, New Delhi).
- Their emails and mobile numbers.
- Staff: priya@ (owner), arjun@ (manager) and neha@stitchford.com (assistant), seeded with a sample password.
- Journal author: Meera Iyer, the byline of the three shirt guides.

**Orders and dates:**
- Dates (late October 2026).
- Order numbers (SF-0287 to SF-0396; new orders from SF-0419, invoiced as SF/2026-27/0419; returns from RT-0120).
- AWB numbers and the carrier (Delhivery).

## 17. Open decisions

- Photography: the generated product images and four free-licence editorial photographs of shirts and cloth stand in (§14). The brand name, logo and palette are decided (design/brand).
- **Assortment for India.** The mockups lead with coats for North-Indian winter and travel, with a Diwali gifting band, which Stitchford does not have (STITCHFORD.md §8). If the client later sells festive or occasion shirts, the home campaign can lead with them during October and November through the season and the home page's words, without a gifting band.
- Cash on delivery: offered to ₹3,000 with a ₹49 fee to start with (STITCHFORD.md §5); raise, lower or remove the fee in the office.
- Whether international orders are accepted. The footer currently says "We deliver across India."
- The atelier, fittings, alterations and repairs: decided, not offered (STITCHFORD.md §5 and §8), and taken out: their pages, links, bands, settings and facts are gone, and an old address answers 404.
- The payment gateway, which decides the exact UPI and card screens.
- **To confirm with the owner's accountant before launch** (STITCHFORD.md §5; src/lib/pricing.ts and src/lib/tax-invoice.ts point here):
  - GST on the delivery and cash on delivery fees: charged by the seller with the goods, so taken as part of the value of the supply (CGST Act s.15(2)(c)) and taxed at the goods' rate, the highest GST rate among the order's lines (5% for shirts), rather than as a separate service at 18%.
  - The SAC code printed on the invoice's fee rows: 996812 (courier services), with quantity 1, the taxable value, the rate and the GST of each fee.
