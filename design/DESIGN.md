# Selvedge: storefront design system, second edition

**Status:** design only, no build yet. The visual design lives on the canvas:
https://claude.ai/artifact/LNoQvaKi2GaGtkRGj9id7L (29 boards across four pages: System, Desktop pages, Mobile, Other stores).

**Demo brand:** *Tenter*. Tenter is a stand-in luxury clothing label selling in India, in Indian rupees. Every name, price, policy, address and date in the mockups is placeholder content to replace (see §16). The brand name and logo will be decided later; the wordmark is a typeset placeholder.

**Scope:**
- A luxury clothing store for women and men, with a Women / Men switch while both are open; either can be turned off (SIDES.md). **monocuff sells men's shirts only** (design/MONOCUFF.md §3): the switch, the closed-side page and every Women choice are gone, and the shop reads as the one-side state below, for good.
- The same pages can be re-skinned for other kinds of store (see §15).

**What changed in this edition:**
- Rupee pricing with GST-inclusive display.
- An India checkout: PIN code, UPI first, EMI and net banking.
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

The palette is a selvedge too. **Indigo** is the cloth, **calico** is the unbleached edge, and a single **madder** thread is the brand's signature.

## 2. Principles

1. **Calm pages, crafted edges.** Use space and quiet type everywhere. Put the detail at edges, labels and seams.
2. **Every detail is information.** Labels say where a piece was made, swatches name the fabric, and captions give the model's height and size. Nothing is ornament alone.
3. **Shopping stays familiar.** Navigation, filters, the buy box, the bag and checkout follow tested patterns (Baymard, NN/g) and the conventions Indian shoppers expect. The editorial voice lives in stories and campaigns.
4. **Photography carries the colour.** Indigo, chambray and calico frame the pictures. Madder appears only as a thread at the edge, as an error, or for Sale; never as a wash.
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

Selvedge answers each of these differently:
- A cool chambray ground instead of cream.
- Tinted indigo ink instead of black.
- A classical book serif, set precisely, instead of a trendy display face.
- Capitals only on the wordmark and woven labels.
- Numbers only for real sequences, such as gallery position, checkout sections and tracking.
- One planned motion, and no others.
- Plain retail copy (see §13).

## 4. Colour: the dye book

There are three token layers:

- **Named colours.** Another store swaps only these.
- **Roles.** These are what components reference.
- **Components.**

### 4.1 Named colours

| Name | Hex | Use |
|---|---|---|
| Chambray | `#F0F1F3` | Page ground, with a 3% paper grain overlay. Lifted one step in this edition so photographs on grey studio backdrops sit forward of the page. |
| Chambray deep | `#E1E4E8` | Sunk panels, image placeholders |
| Calico | `#F7F6F2` | Surfaces: drawers, menus, inputs, order summary, text panels |
| Manila | `#E7DCC3` | Woven labels, swing tags, gift card |
| Rule | `#C8CCD4` | Decorative hairlines only |
| Thread | `#77809A` | Control borders (inputs, sizes, swatches) |
| Indigo | `#1A2238` | Ink: text, icons, primary buttons, selected states |
| Indigo deep | `#121829` | Inverse grounds: footer, atelier band |
| Washed indigo | `#4A5470` | Secondary text, captions, metadata |
| Madder | `#A3302A` | The selvedge thread, error text, Sale prices and the Sale nav item |
| Loden | `#3B5A45` | In stock, success, delivered |
| Chalk blue | `#2F4A8A` | The tailor's chalk mark on light grounds |
| Weld | `#C9A13B` | Chalk mark and focus ring on dark grounds |

**Inverse-only tokens:**
- Muted inverse `#A9B0C2`.
- Small print `#8D95AA`.
- Thread inverse `#6B7590`.
- Madder inverse `#E8A898` (the thread on dark).
- Body text on dark `#C9CEDA`.
- Hairline on dark `#3A4257`.

Pattern paper (the dot-and-cross background) uses `#F3F1EA`, with the pattern at 55% opacity.

### 4.2 Roles

| Role | Named colour |
|---|---|
| `ground` | Chambray |
| `surface` | Calico |
| `surface-sunk` | Chambray deep |
| `tag` | Manila |
| `ink` | Indigo |
| `ink-muted` | Washed indigo |
| `line` | Thread |
| `hairline` | Rule |
| `thread` | Madder |
| `thread-text` | Madder: the thread's colour where it is text or a small mark (link hovers, "Only 2 left" and its corner). Another store points it at its alert colour when its edge is too light for text (§15) |
| `positive` | Loden |
| `inverse` | Indigo deep |
| `focus` | Indigo, 2 px ring with a 2 px offset; Weld on inverse grounds |

### 4.3 Checked pairs (WCAG 2.2, recomputed for the new ground)

**Text pairs:**

| Pair | Ratio | Level |
|---|---|---|
| Indigo on chambray | 13.97 : 1 | AAA |
| Indigo on calico | 14.60 : 1 | AAA |
| Indigo on manila | 11.60 : 1 | AAA |
| Washed indigo on chambray | 6.65 : 1 | AA |
| Washed indigo on calico | 6.95 : 1 | AA |
| Washed indigo on manila | 5.52 : 1 | AA |
| Madder on chambray | 6.17 : 1 | AA |
| Madder on calico | 6.44 : 1 | AA |
| Loden on chambray | 6.80 : 1 | AA |
| Loden on calico | 7.10 : 1 | AAA |
| Chalk blue on chambray | 7.53 : 1 | AAA |
| Calico on indigo | 14.60 : 1 | AAA |
| Muted inverse on indigo deep | 8.14 : 1 | AAA |
| Small print on indigo deep | 5.90 : 1 | AA |

**Non-text pairs:**

| Pair | Ratio | Rule |
|---|---|---|
| Thread on chambray | 3.48 : 1 | Passes the 3 : 1 non-text minimum |
| Rule on chambray | 1.42 : 1 | Never the only edge of a control |

Colour is never the only signal:
- Swatches are named.
- Sold-out sizes are dashed and struck through, and say "Sold out".
- Low stock is said in words ("Only 2 left in M").
- Errors carry an icon and a sentence.
- Sale prices read "₹47,950, was ₹68,500".

### 4.4 Intended proportion on a page

| Colour | Share |
|---|---|
| Chambray ground | about 56% |
| Photography | about 24% |
| Calico | about 9% |
| Indigo | about 8% |
| Manila | about 2.5% |
| Madder | under 1% |

### 4.5 Seasonal themes (internal, for campaigns and journal stories)

A campaign or a journal story may borrow a ground and a meta colour from its photographs. Shop pages, the bag and checkout never change.

- Only one season is live for customers at a time; it is currently **Winter 2026** on both Women and Men.
- The theme names below are internal design tokens and never appear in customer copy.

| Theme | Ground | Meta | Ratio |
|---|---|---|---|
| Winter theme (slate) | `#E3E7EB` | `#4E5D72` | 5.4 : 1 |
| Summer theme (sage) | `#E6E9E1` | `#55644F` | 5.2 : 1 |
| Festive theme (rust) | `#EFE7DF` | `#8A4325` | 5.9 : 1 |

The rust theme also uses caption `#6B5A4E` (5.4 : 1). On the canvas, the men's journal story uses it.

## 5. Typography: two voices, never more

| Role | Face | Licence | Used for |
|---|---|---|---|
| House voice | **Baskervville** (ANRT), 400–700, with italic | OFL | Display, headings, product names, editorial text at 20 px and up, captions in italic |
| Shop voice | **Schibsted Grotesk**, 400 / 500 / 600 | OFL | Navigation, **every price and amount**, sizes, forms, body text below 20 px, all UI |

**The free pair is confirmed.** If the client later wants paid faces, the role tokens stay and only the files change. A suitable pair would be Sastre (NM Type) for headings and Die Grotesk (Klim) for the interface; check that both have the ₹ sign.

**Faces set aside** because they now read as defaults: Inter, Poppins, Montserrat, Playfair Display, Cormorant, Instrument Serif, Fraunces and Space Grotesk.

### 5.1 Scale (px, desktop / phone)

| Token | Desktop | Phone | Face | Notes |
|---|---|---|---|---|
| display | 96 | 52 | Baskervville | Home and journal heroes only; line-height 0.95, tracking −0.025em |
| h1 | 64 | 40 | Baskervville | Collection, account, wishlist, confirmation, returns, 404 |
| product-name h1 | 52 | 34 | Baskervville | Product page |
| h2 | 44 | 32 | Baskervville | |
| h3 | 28 | 23 | Baskervville | |
| card name | 21 | 17 | Baskervville | fabric line in italic at 16 / 14 |
| editorial | 21 | 19 | Baskervville | line-height 1.6, 55–70 characters per line |
| body | 15 (16 for long reading) | 15 | Schibsted | line-height 1.55–1.6; 14 is allowed for dense UI |
| small / caption | 13 | 13 | Schibsted | |
| label | 11, caps | 10 | Schibsted 500 | tracking 0.09em; woven labels only |

### 5.2 House rules

- Sentence case everywhere. Capitals belong to the wordmark and woven labels only.
- A product name is always two lines: **the name in roman, the fabric in italic** beneath it. For example, *The Ink Coat* / *in double-faced wool*.
- **Amounts are always set in Schibsted Grotesk.** Baskervville has no rupee sign (checked against the Google Fonts files: Schibsted Grotesk has U+20B9 and Baskervville, roman and italic, does not). Never put an amount in a serif heading. Write "Your refund is on its way" and give the amount in body text.
- **Figures:**
  - Prices and totals use proportional lining figures, right-aligned in columns.
  - Tabular figures are used only on digit-only spans: sizes, quantities, measurements, order numbers, times.
  - In Schibsted Grotesk the tabular comma is as wide as a digit, so tabular prices print as "₹1 , 48 , 000".
- The serif never sets running text below 20 px. The grotesque never sets a headline. Small UI headings such as "Delivery" or "Size" are the one exception.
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
| Product | 2 : 3 |
| Editorial portrait | 4 : 5 |
| Campaign | 3 : 2 |
| Phone hero | about 3 : 4 |

- **One product, one image set.** A photograph never stands for two different products.
- Grid and rail cards use the full-length image wherever one exists; waist-up crops and details go to the gallery.
- Alt text describes what is actually in the frame.

**Shape and grouping:**
- Corners are square. Only the swing tag (clipped corners) and swatch edges (pinked) are cut.
- **No card shadows.** Only drawers, dialogs and menus cast one: `0 24px 48px -24px rgba(18,24,41,.5)`, with a 1 px thread border.
- Group content with hairlines and spacing, not bordered boxes.
- Text always sits on a solid ground: never on pattern paper or over busy photography.

**Texture:** the ground carries a 3% monochrome paper grain (a 256 px tiled PNG).

**Page frame:**
- Every shop page has the same header and the same full footer.
- Checkout and the payment screens use a reduced header (wordmark, "Back to bag", "Secure checkout", help number) and a compact footer.

## 7. Signature details: the finishing

| Detail | What it is | Allowed on | Never |
|---|---|---|---|
| **Selvedge edge** | 5 px band, top to bottom: 1 px indigo, 2 px calico, 1 px madder, 1 px calico. Inverse: calico line and a madder-inverse thread. | Top of every page, the leading edge of drawers and menus, the top of the footer | As a section divider, under headings, or in a second colour |
| **Woven label** | Manila twill (135° hairline weave), folded ends (3 px inset shade), 11 px caps. Labels in use: New season, Low stock, Sale, Made in Portugal, Hand-finished, Gift card. | Product cards (one at most), the product page, the bag | Slogans, buttons |
| **Swatch** | A *photographed* cut of real cloth with a pinked (zigzag) lower edge, named beneath | Colour choice, "Shop by fabric" | Unnamed colour dots on the product page |
| **Care label** | Narrow satin label: composition, origin, ISO care symbols (each with a text name), style and colour code | Once, in the product page's "Fabric & care" section | Anywhere else |
| **Swing tag** | Manila, clipped top corners, punched hole, string | Sale prices, gift cards, a price change in the bag | Ordinary product cards |
| **Tailor's chalk** | A hand-drawn stroke, ideally scanned from real chalk: blue on light, weld on dark | One per screen at most, editorial moments only: a hero line, a pull quote | Product, bag or checkout pages |
| **Pattern paper** | Dot-and-cross pattern-room paper | Illustrations on the size guide, technical flats, empty states, repairs, 404 | Behind any text |
| **Technical flat** | Line drawing of the garment with measurement points A–D | Product gallery (last frame), size guide | Decoration |
| **Order summary** (internally "the docket") | Ruled rows, a perforation before the total, the total with "Includes GST of ₹…" beneath. Customers only ever see "Order summary"; the order number first appears on the confirmation. | Bag, checkout, confirmation, payment screens | Product cards |
| **Tape measure** | A real scale with ticks every 10 and every 50 | Collection progress ("Showing 6 of 18 items"), size guide | Spinners, decorative dividers |
| **Informing captions** | What the frame shows, then the model's height (ft and in, with cm) and size, then the photo credit | Every editorial and product photograph | Numbering images that are not a real sequence |

**Production notes for the build:**
- Swatches should be photographed from the client's real fabrics at the same scale and light.
- The chalk mark and woven-label texture should be scanned from real material.
- The CSS versions on the canvas are stand-ins.

## 8. Components

The Components board on the canvas is the reference; build from it.

- **Header:**
  - Selvedge edge.
  - A single static announcement line (no carousel). Currently: "Order by Tuesday 3 November for delivery before Diwali. Gift wrapping is complimentary.", followed by "Book a fitting".
  - Header row: the Women / Men switch on the left, the wordmark in the centre. On the right: a Search button with a visible label, Account, Wishlist and a filled "Bag (2)".
  - With one side open, Search takes the switch's place at the start of the header row, 200 px wide, and Account, Wishlist and Bag stay at the end. The wordmark does not move.
  - The navigation row below is opaque. The current section is underlined in madder and carries `aria-current`. Sale is the last item, in madder.
  - **Women nav:** New in, Coats & jackets, Knitwear, Shirts & blouses, Dresses, Trousers & skirts, Accessories, Fabrics, Journal, Sale.
  - **Men nav:** New in, Coats & jackets, Tailoring, Knitwear, Shirts, Trousers, Accessories, Fabrics, Journal, Sale.
  - **monocuff's nav (the only one):** New in, Oxford shirts, Linen shirts, Cuban collar shirts, Formal shirts, Denim shirts, Fabrics, Journal, Sale (MONOCUFF.md §4.1).
- **Women / Men switch** (Tenter only; monocuff has none):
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
  - A no-results state with a spelling hint, popular searches and a client advisor link.
- **Product card:** exactly two variants.

  | Variant | Name / fabric line | Wishlist button | Where |
  |---|---|---|---|
  | Full | 21 / 16 px | 44 px, top right | Desktop |
  | Compact | 17 / 14 px | 44 px | Phone |

  Both have:
  - A 2 : 3 image, with at most one woven label at the top left.
  - Price at the left and the colour count at the right.
  - An optional stock line in words.
- **Filters (collection):**
  - Toolbar: Size, Colour, Fabric, Price, Sale, Sort.
  - Applied chips with "Clear all". Filters always agree with the grid shown.
  - On phones: a sticky "Filter and sort (1)" button that opens a sheet with sort, size, colour, fabric, price bands, a "Sale only" switch, and "Show 6 items".
- **Size selector:**
  - Buttons, not a dropdown, with the size guide link beside them, and a conversion line beneath ("S is UK 8 and EU 36").
  - Low stock: "Only 2 left". Sold out: dashed and struck, with "Notify me" (no account needed).
  - "Add to bag" is always a filled button. Pressed without a size, it shows "Please select a size" by the size legend and moves focus there.
- **Delivery check** (product page): PIN code, the dated promise ("Arrives Thursday 29 October. Free delivery."), express eligibility, returns and the WhatsApp advisor link.
- **Buttons:**
  - Primary: ink fill, 52–56 px tall, one per view.
  - Secondary: thread or ink outline, 44–48 px.
  - Text links are always underlined, except in footer link lists.
  - Actions are `<button>`; navigation is `<a>`.
- **Fields:**
  - Label above, never placeholder-only. Helper text below, and an explanation for sensitive fields (mobile number).
  - Errors: madder border, an icon and a specific sentence ("Enter a 6-digit PIN code, for example 400050").
  - Correct `autocomplete` and `inputmode` attributes.
- **Accordions** (product details): vertical, never tabs. The first section is open.
- **Messages:** a loden success panel (`role=status`); a toast "Added to your bag". Empty states put the text on calico, with the pattern only in the illustration.
- **Icons:** 1.3 px strokes on a 20 px grid, square ends, beside a word in the header. Set: search, account, wishlist (heart), bag, size guide, delivery, returns, secure, alterations, repairs, fitting, filter.

## 9. Page blueprints

- **Home:**
  - A full-bleed campaign photograph.
  - Then an editorial band: woven label "Winter 2026", display headline "Coats for winter and travel", a short factual paragraph, one full-scope call to action ("Shop women's coats"), and a shop-the-look caption with the model's size.
  - "Shop by category": a typographic index with counts.
  - "New this week".
  - One inverse atelier band (bound seams, shanked buttons, hand-felled hems).
  - "Shop by fabric", as photographed swatches.
  - "Diwali gifts", with still lifes, the gift card, and the gifting cut-off.
  - Journal teasers.
  - Services as one plain sentence with inline links.
  - With one side open there is no switch under the phone header; Diwali gifts and Shop by fabric have designed forms for short rows (SIDES.md §5).
- **Collection:**
  - Breadcrumb, H1 with count.
  - Filter toolbar and applied chips.
  - Three-column grid of full cards, with one full-width "shop the look" row on the standard ground. Where a row would otherwise be short, an editorial tile ("Fittings at the atelier") fills the slot at the same size as a card, with no price.
  - A rail never leaves an empty column: with fewer cards than columns the heading takes the free columns, as New in does; one card takes New in's single form or two halves; an odd count in two columns puts the first card across both in a 3 : 2 frame (SIDES.md §7.1). A collection grid is a listing and keeps the fittings tile.
  - "Load more" with a tape-measure progress bar. No infinite scroll.
- **Product:**
  - Breadcrumb.
  - Gallery: front, full length, back, "The fabric, up close", a film tile, and the technical flat.
  - Sticky buy box:
    - name and fabric;
    - price, "Inclusive of all taxes", and no-cost EMI from ₹11,417 a month;
    - rating;
    - named colours;
    - size buttons with the conversion line and the guide;
    - "Add to bag" and "Add to wishlist";
    - the PIN delivery check;
    - "Made in Portugal".
  - Accordions: Description, Fabric & care (care label), Size & fit, Delivery & returns, and Product details (country of origin, marketer and address, MRP inclusive of all taxes, net quantity, style code, customer care).
  - Then "Complete the look" and "You may also like".
  - A rail never leaves an empty column: with fewer cards than columns the heading takes the free columns, as New in does; one card takes New in's single form or two halves; an odd count in two columns puts the first card across both in a 3 : 2 frame (SIDES.md §7.1). A collection grid is a listing and keeps the fittings tile.
- **Size guide drawer:** cm / in switch, chart with UK/India and EU sizes, garment measurements linked to the flat drawing, a size finder, how to measure, and links to WhatsApp and a video fitting.
- **Bag drawer:**
  - "Added to your bag", then the order summary with quantity controls, gift wrap, delivery date, total and GST.
  - "Go to checkout", plus "Pay with UPI" when the total is within the UPI limit; EMI from the monthly figure.
  - "Free returns within 30 days, with doorstep pickup".
- **Checkout** (one page, three numbered sections):
  1. Contact: mobile first, email, unticked WhatsApp and newsletter consent, "Sign in".
  2. Delivery: Indian address with PIN autofill, GSTIN option, Standard (free) or Express (₹750).
  3. Payment: UPI, card, net banking, EMI, cash on delivery (shown disabled above ₹50,000).

  The button reads "Pay ₹88,300". The order summary sits alongside.
- **Payment screens:** approve in your UPI app (with countdown), scan a QR code, choose an EMI plan, confirming your payment, and payment failed (with "No money has been taken").
- **Order confirmation:** "Thank you, Ananya", the order number, delivery date, address, payment, order summary, what happens next, "Track your order", and the GST invoice.
- **Sign in:** mobile number and a 6-digit one-time code; email and password as the alternative; "Continue as a guest".
- **Wishlist:** cards with size and "Add to bag", "Notify me" for sold-out sizes, "Share your wishlist" (not built yet; when it is, it shares the pieces on sale only), then "You may also like". Pieces that can no longer be ordered sit below the cards in a quiet "No longer available" group (SIDES.md §14).
- **Account:**
  - Orders & returns first. Tracking shows the date, progress, carrier and AWB, history, contents and actions.
  - The refund status.
  - Earlier orders with "Download GST invoice". "Return" appears only inside the 30-day window; "Book a repair" appears outside it.
- **Return request:** choose items and reason, refund or exchange, a doorstep pickup date, and where the refund goes.
- **404:** "We can't find that page", search, and four routes back.
- **Closed-side page** (Tenter only; in monocuff every /women address is the ordinary 404) (an old link to the side that is off, SIDES.md §10.4): the 404 layout, with status 404, "This page is not available", "We are not selling men's clothing at present. Orders already placed are delivered, returned and repaired as usual.", search, and four routes: Shop women's clothing, Gift cards, Track an order, Contact client services.
- **Journal:** in the rust theme. Full-bleed hero, title and byline, editorial text at 21 px with a drop cap, a pull quote with a chalk bracket, captioned images, "Shop the story" (with "Add all three to bag") and "Read next".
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
- No-cost EMI on select credit cards.
- UPI is capped at ₹1,00,000 per transaction, so the bag shows "Pay with UPI" only within that limit.
- Cash on delivery is shown but disabled above ₹50,000. The exact policy is the client's decision.
- Never Apple Pay or PayPal.

**Address and contact:**
- Mobile number (+91, 10 digits) first.
- PIN code (6 digits) fills the city and state.
- Fields: flat, house no. and building; street and area; landmark (optional); state from a list.
- Optional GSTIN for a business invoice.

**Delivery and returns:**
- A dated promise by PIN code.
- Express next day in metro cities (₹750, order by 1 pm).
- A delivery code shared with the courier at handover.
- Free returns within 30 days with doorstep pickup. Where pickup is not available, the customer self-ships and is reimbursed.
- "Download GST invoice" on every order.

**Sizes:**
- Women XS–XL = UK and India 6–14 = EU 34–42 (Tenter).
- Men's coats by chest in inches (36–46) (Tenter).
- **monocuff:** one shirt system, S, M, L, XL, XXL, 3XL, each with the chest in inches it is named for: S (38), M (40), L (42), XL (44), XXL (46), 3XL (48); the chart in MONOCUFF.md §4.4, editable in the office.
- Model heights in feet and inches, with cm in brackets.

**Client services:**
- Phone and WhatsApp with hours in IST.
- Fittings at the Mumbai atelier or by video.

**Legal** (Consumer Protection (E-Commerce) Rules 2020 and Legal Metrology):
- The footer carries the seller's legal name, registered address, GSTIN and a Grievance Officer with contact details.
- Every product page gives country of origin, marketer name and address, MRP inclusive of all taxes, net quantity and customer care contact.
- Marketing consent (email and WhatsApp) is always opt-in and never pre-ticked (DPDP Act 2023).

**Season:**
- The canvas is dated late October 2026, in the run-up to Diwali (8 November).
- The announcement line and the gifts band use the gifting cut-off.

## 13. Voice and copy

**Rules for every word a customer reads:**
- **Professional retail English.** It should read as if written by Net-a-Porter or Mr Porter, for Indian shoppers: plain, specific, calm.
- **Labels name things; they never describe the interface.** No "S selected", "choose one", "Size · 1", "letter sizes", "click here".
- **No internal names in customer copy:** docket, chapter, slot, token, variant, component.
- **No template variables:** stand-ins are realistic and listed in §16.
- **No mannered or invented phrasing,** and no manifesto lines.
- **No "A · B · C" strings.** Write a phrase ("Order TN-0396, placed 21 October"). Breadcrumbs use "/".
- **Facts over adjectives:** "620 g per metre, brushed on both faces", not "luxuriously soft".
- **Full-scope links:** "Shop women's coats", not "Shop now".
- **Policies in plain words, near the decision:** "Free returns within 30 days, with doorstep pickup."
- **Spelling and formats:** British-Indian spelling, dates in words ("Thursday 29 October"), times as "10 am".
- **Literary voice** is allowed only in the home hero paragraph, the atelier band and journal text, and even there it stays factual.
- **Copy to avoid:** "Elevate", "timeless essentials", "curated", exclamation marks, emoji, discount-led newsletter pitches.
- **Side words:** labels that only told the sides apart drop the side's name when one side is open; words that describe the clothes keep it; the closed side is never named except on the closed-side page (SIDES.md §3). monocuff names no women anywhere and never pairs "women and men" (MONOCUFF.md §3.7).

**Glossary (one term per concept):**

| Concept | Use | Never |
|---|---|---|
| Shopping bag | Bag; "Bag (2)" | basket, cart, "Bag 2" |
| Saved products | Wishlist; "Add to wishlist"; "Move to wishlist" | Saved, Save for later |
| Count | items ("24 items", "Showing 6 of 18 items") | pieces (editorial prose only) |
| Material, in the interface | Fabric; "Fabrics", "Shop by fabric", "Fabric & care" | cloth, Cloth library |
| Discounted goods | Sale | Archive sale, Reduced |
| No charge, in a price cell | Free | Complimentary (prose only) |
| Out of stock | Sold out, with "Notify me" | Tell me when |
| Low stock | "Only 2 left in M"; label "Low stock" | Last pieces |
| Order identifier | "Order TN-0418"; "Order summary" | Docket |
| Product rails | Complete the look; You may also like; Shop the story | Wear it with, Other coats to consider |
| Category index | Shop by category | The wardrobe |
| Search | Search | Search coats, cloth… |
| Sending goods | Delivery, arrives | Shipping |
| Account | Sign in, Create an account, Continue as a guest | Log in (mixed) |
| A piece that cannot be ordered at all (side off, archived) | "No longer available" (heading); "This item is no longer available." (sentence) | Unavailable, Discontinued, Out of stock (stock is "Sold out") |

## 14. Imagery direction

- **Shoot style:** a consistent backdrop and seasonal set per collection, in natural or soft directional light. Models are captioned with height and size.
- **Shots per product:** front, full length, back or side, a fabric close-up, a short film (16–24 s, no sound), and a technical flat.
- **Rules:**
  - One product, one image set. Check every stock image against the garment, not just the file name: during this round two stock photos turned out to show the same coat under two product names, so one product (the Long Trench) was retired and another (the Market Tote, whose photo showed a coat pocket) was dropped.
  - Full length in grids.
  - At most three appearances of one model per screen.
  - Still lifes for accessories and gifts.
- **House grade:**
  - Desaturate about 10%.
  - Lift blacks to about 4.5%, with a gentle highlight roll-off.
  - Split-tone shadows toward loden-black `#1F231C` and highlights toward calico `#F4EFE6`, up to 10% each.
  - Add a fine luminance grain (σ ≈ 1.2%).
- **Mockup photography:** cottonbro studio and other photographers via Pexels (free licence). Replace all of it with the client's own photography.

  | Set | Pexels IDs |
  |---|---|
  | Men's loden set | 8358777–8358800 |
  | Women's trench set | 8343176–8343208 |
  | Women's ink coat set | 8360764–8360790 |
  | Single images | 7760027 (stone trench), 17938982 and 28888095 (men's knitwear), 45057 (gloves) |
  | Fabric macros | 34850999, 4863008, 459473, 11733651, 7794331, 8465951 |
  | Atelier | 6461169, 5830661, 7998224 |
  | Other-store images | 9130691, 8054395, 16309237 |

## 15. Re-skinning for another store

Change three layers. Everything else stays:

1. **Dye book:** swap the named colours, keeping the roles. Check the pairs in §4.3 again.
2. **House voice:** swap the display typeface, and check it for ₹ (or keep amounts in the interface face as here). The interface face stays.
3. **Motif set:** borrow each slot from how that product is made and sold.

| Slot | Clothing (Selvedge) | Ceramics (Fettle) | Skincare (Stillroom) | Coffee (Chaff) |
|---|---|---|---|---|
| Signature edge | Selvedge, madder thread | Glaze line, celadon | Batch line, amber | Roast line, cherry |
| Fact label | Woven label | Impressed maker's seal | Printed batch label | Ink-stamped lot |
| Variant picker | Fabric swatch, pinked | Glaze test tile | Scent vial | Roast scale |
| Spec card | Care label | Clay & firing card | Ingredient card | Cupping card |
| Hand mark | Tailor's chalk | Underglaze pencil | Botanical pencil | Grease pencil |
| Working paper | Dot-and-cross paper | Kiln-shelf grid | Lab notebook grid | Cupping form |
| Measure | Tape measure | Ruler | Measuring cylinder | Scale in grams |
| House voice | Baskervville | Brygada 1918 | Bona Nova | Castoro |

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

**Brand:**
- Brand name and wordmark (*Tenter*); the letter-spaced Baskervville wordmark is a placeholder until the logo is decided.

**Products, prices and policies:**
- Every product name, price, colour, size range, fabric origin and garment measurement. The stand-in range is 11 photographed products, from the Driving Gloves at ₹8,900 to the Ink Coat at ₹68,500, plus two text-only items in the order history; the boards hold the full list.
- Policies:
  - return window (30 days);
  - complimentary alterations (30 days);
  - repairs;
  - delivery speeds;
  - the express price (₹750);
  - cut-off times;
  - the Diwali gifting date;
  - cash-on-delivery limit (₹50,000);
  - EMI terms and the banks named.

**Company details:**
- Seller name: Tenter Atelier Private Limited.
- Address: 14 Rampart Row, Kala Ghoda, Mumbai.
- GSTIN: 27ABCDE1234F1Z5.
- Grievance Officer: Rohan Desai, grievance@tenter.in.
- Client services: +91 22 6900 0418.
- WhatsApp.
- The making story (a family workshop in Guimarães, Portugal).

**Sample people:**
- Customers: Ananya Rao (Bandra West, Mumbai) and Kabir Mehta (Panchsheel Park, New Delhi).
- Their emails and mobile numbers, and the UPI ID.
- Journal author: Meera Iyer.
- Reviewers.

**Orders and dates:**
- Dates (late October 2026).
- Order numbers (TN-0418 and others).
- AWB numbers and the carrier (Blue Dart).
- Ratings (4.8 out of 5, 32 reviews).

## 17. Open decisions

- The real brand name, logo and photography.
- **Assortment for India.** The mockups lead with coats for North-Indian winter and travel, with a Diwali gifting band. If the client sells festive or occasion wear, the home campaign should lead with it during October and November. The system already supports this through the seasonal themes.
- Cash on delivery: offered, capped, or not offered.
- Whether international orders are accepted. The footer currently says "Delivering across India".
- Whether the Mumbai atelier exists. Fittings, alterations and repairs assume one; remove or rename those if not.
- The payment gateway, which decides the exact UPI, EMI and card screens.
