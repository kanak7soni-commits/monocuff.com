# Selvedge: storefront design system, first edition

**Status:** design only, no build yet. The visual design lives on the canvas:
https://claude.ai/artifact/LNoQvaKi2GaGtkRGj9id7L (23 boards across four pages: System, Desktop pages, Mobile, Other stores).

**Demo brand:** *Tenter*. This is a stand-in luxury clothing label, so every name, price, policy and date in the mockups is placeholder content to replace (see §15).

**Scope:** a luxury clothing store for women and men, with a Women / Men switch. It is designed so the same pages can be re-skinned for other kinds of store (see §14).

---

## 1. The idea

*selvedge, n.* The self-finished edge of a woven cloth, which keeps it from fraying. Mills weave a coloured thread into it, so a length of cloth can always be traced back to where it was made.

A garment is judged at its edges. Selvedge applies the same idea to a shop:

- The pages themselves are calm and generous.
- The craft is concentrated in the finishing: the edge, the label, the swatch, the care label, the docket.
- Each of those details is borrowed from how clothes are actually made and sold.
- Each one carries real information, and each has a short list of places where it is allowed.

The palette is a selvedge too. **Indigo** is the cloth, **calico** is the unbleached edge, and a single **madder** thread is the brand's signature.

## 2. Principles

1. **Calm pages, crafted edges.** Use space and quiet type everywhere. Put the detail at edges, labels and seams.
2. **Every detail is information.** Labels say where a piece was made, swatches name the cloth, and captions give the model's height and size. Nothing is ornament alone.
3. **Shopping stays familiar.** Navigation, filters, the buy box, the bag and checkout follow patterns that have been tested (Baymard, NN/g). The editorial voice lives in stories and campaigns.
4. **Photography carries the colour.** Indigo, chambray and calico frame the pictures. Madder appears only as a thread at the edge, never as a wash.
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
- Numbers only for real sequences, such as gallery position, checkout steps and tracking.
- One planned motion, and no others.

## 4. Colour: the dye book

There are three token layers:

- **Named colours.** Another store swaps only these.
- **Roles.** These are what components reference.
- **Components.**

### 4.1 Named colours

| Name | Hex | Use |
|---|---|---|
| Chambray | `#ECEEF0` | Page ground, with a 3% paper grain overlay |
| Chambray deep | `#E1E4E8` | Sunk panels, image placeholders, table stripes |
| Calico | `#F7F6F2` | Surfaces: drawers, menus, inputs, docket |
| Manila | `#E7DCC3` | Woven labels, swing tags, size-guide card |
| Rule | `#C8CCD4` | Decorative hairlines only |
| Thread | `#77809A` | Control borders (inputs, sizes, swatches) |
| Indigo | `#1A2238` | Ink: text, icons, primary buttons, selected states |
| Indigo deep | `#121829` | Inverse grounds: footer, atelier band, checkout header |
| Washed indigo | `#4A5470` | Secondary text, captions, metadata |
| Madder | `#A3302A` | The selvedge thread, error text, "Reduced" prices |
| Loden | `#3B5A45` | In stock, success, delivered |
| Weld | `#C9A13B` | Chalk mark and focus ring on dark grounds |

**Inverse-only tokens:**
- Muted inverse `#A9B0C2`
- Thread inverse `#6B7590`
- Madder inverse `#E8A898` (the thread on dark)
- Body text on dark `#C9CEDA`
- Hairline on dark `#3A4257`

Pattern paper (the dot-and-cross background) uses `#F3F1EA` with a pattern at 55% opacity.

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
| `positive` | Loden |
| `inverse` | Indigo deep |
| `focus` | Indigo, 2 px ring with a 2 px offset; Weld on inverse grounds |

### 4.3 Checked pairs (WCAG 2.2)

**Text pairs:**

| Pair | Ratio | Level |
|---|---|---|
| Indigo on chambray | 13.6 : 1 | AAA |
| Indigo on calico | 14.6 : 1 | AAA |
| Indigo on manila | 11.6 : 1 | AAA |
| Washed indigo on chambray | 6.5 : 1 | AA |
| Washed indigo on manila | 5.5 : 1 | AA |
| Madder on chambray | 6.0 : 1 | AA |
| Loden on calico | 7.1 : 1 | AAA |
| Calico on indigo | 14.6 : 1 | AAA |
| Muted inverse on indigo deep | 8.1 : 1 | AAA |

**Non-text pairs:**

| Pair | Ratio | Rule |
|---|---|---|
| Thread on chambray | 3.4 : 1 | Passes the 3 : 1 non-text minimum |
| Rule on chambray | 1.4 : 1 | Never the only edge of a control |

Colour is never the only signal:
- Swatches are named.
- Sold-out sizes are dashed and struck through.
- Low stock is shown with a notch and also said in words.
- Errors carry an icon and a sentence.
- Sale prices say "Reduced from".

### 4.4 Intended proportion on a page

| Colour | Share |
|---|---|
| Chambray ground | about 56% |
| Photography | about 24% |
| Calico | about 9% |
| Indigo | about 8% |
| Manila | about 2.5% |
| Madder | under 1% |

### 4.5 Chapter themes (collection-scoped)

A seasonal story may borrow a ground and a meta colour from its photographs. Only campaign and journal pages do this. Shop pages, the bag and checkout never change.

| Chapter | Ground | Meta | Ratio |
|---|---|---|---|
| Winter, in slate | `#E3E7EB` | `#4E5D72` | 5.4 : 1 |
| Spring, in sage | `#E6E9E1` | `#55644F` | 5.2 : 1 |
| Autumn, in rust | `#EFE7DF` | `#8A4325` | 5.9 : 1 |

The rust chapter also uses caption `#6B5A4E` (5.4 : 1).

## 5. Typography: two voices, never more

| Role | Face | Licence | Used for |
|---|---|---|---|
| House voice | **Baskervville** (ANRT), 400–700, with italic | OFL | Display, headings, product names, editorial text at 20 px and up, captions in italic |
| Shop voice | **Schibsted Grotesk**, 400 / 500 / 600 | OFL | Navigation, prices, sizes, forms, body text below 20 px, all UI |

**Upgrade slot** for a client with budget:
- Headings: **Sastre** (NM Type, 2026), a text serif drawn from tailor's chalk marks.
- Interface: **Die Grotesk** (Klim).

Role tokens stay the same; only the font files change.

**Faces set aside** because they now read as defaults: Inter, Poppins, Montserrat, Playfair Display, Cormorant, Instrument Serif, Fraunces and Space Grotesk.

### 5.1 Scale (px, desktop / phone)

| Token | Desktop | Phone | Face | Notes |
|---|---|---|---|---|
| display | 96 | 52 | Baskervville | line-height 0.95, tracking −0.025em |
| h1 | 64 | 40 | Baskervville | line-height 1.0 |
| h2 | 44 | 32 | Baskervville | |
| h3 | 30 | 24 | Baskervville | |
| product-name | 21 | 17–18 | Baskervville | cloth line in italic, about 0.76× |
| editorial | 21 | 19 | Baskervville | line-height 1.6, 55–70 characters per line |
| body | 15 | 15 | Schibsted | line-height 1.55–1.6 |
| small / caption | 13 | 13 | Schibsted | |
| label | 11, caps | 10 | Schibsted 500 | tracking 0.09em; woven labels only |

### 5.2 House rules

- Sentence case everywhere. Capitals belong to the wordmark and woven labels only.
- A product name is always two lines: **the name in roman, the cloth in italic** beneath it. For example, *The Ink Coat* / *in double-faced wool*.
- **Prices** use the shop voice at weight 500 with proportional figures. Sizes, measurements, order numbers and totals use tabular figures.
- The serif never sets running text below 20 px. The grotesque never sets a headline. Small UI headings such as "Delivery" or "Size" are the one exception.
- Avoid stacked letter-spaced labels and decorative single italic words.

## 6. Layout, spacing, shape

**Grid:**
- 1440 px and wider: 12 columns, 24 px gutters, 64 px margins.
- Tablet: 8 columns, 32 px margins.
- Phone: 4 columns, 16 px gutters, 16 px margins.
- Fluid margins use `clamp(16px, 4.5vw, 64px)`. Content maximum width is 1440 px.

**Spacing:** 4, 8, 12, 16, 24, 32, 48, 64, 96, 120, 140. Major sections are 120 px apart on desktop and 64 px on phones.

**Image ratios:**

| Use | Ratio |
|---|---|
| Product | 2 : 3 |
| Editorial portrait | 4 : 5 |
| Campaign | 3 : 2 |
| Phone hero | about 3 : 4 |

**Shape:**
- Corners are square. Only the swing tag (clipped corners) and swatch edges (pinked) are cut.
- No card shadows. Drawers and menus are opaque calico, with `0 24px 48px -24px rgba(18,24,41,.5)` and a 1 px thread border.

**Texture:** the ground carries a 3% monochrome paper grain (a 256 px tiled PNG).

## 7. Signature details: the finishing

| Detail | What it is | Allowed on | Never |
|---|---|---|---|
| **Selvedge edge** | 5 px band, top to bottom: 1 px indigo, 2 px calico, 1 px madder, 1 px calico. Inverse: calico line and a madder-inverse thread. | Top of every page, the leading edge of drawers and menus, the top of the footer, completed checkout or tracking steps | As a section divider, under headings, or in a second colour |
| **Woven label** | Manila twill (135° hairline weave), folded ends (3 px inset shade), 11 px caps | Product cards (2 at most), the product page, the bag | Slogans, buttons |
| **Swatch card** | A cut of real cloth with a pinked (zigzag) lower edge, named beneath | Colour choice, the cloth library | Unnamed colour dots on the product page |
| **Care label** | Narrow satin label: composition, origin, ISO care symbols (each with a text name), style and colour code | Once, in the product page's "Cloth & care" section | Anywhere else |
| **Swing tag** | Manila, clipped top corners, punched hole, string | Archive-sale prices, gift cards, a price change in the bag | Ordinary product cards |
| **Tailor's chalk** | A hand-drawn rough stroke: blue chalk `#2F4A8A` on light, weld on dark | One per screen at most, editorial moments only: a hero line, a pull quote, the 404 page | Product, bag or checkout pages; generated marks |
| **Pattern paper** | Dot-and-cross pattern-room paper | Size guide, technical flats, empty states, repairs | Behind body text |
| **Technical flat** | Line drawing of the garment with measurement points A–D | Product gallery (last frame), size guide | Decoration |
| **Docket** | Ruled rows, tabular figures, a perforation before the total, a docket number | Bag, order summary, confirmation | Product cards |
| **Tape measure** | A real scale with ticks every 10 and every 50 | Collection progress ("8 of 14"), size guide | Spinners, decorative dividers |
| **Informing captions** | View, then the model's height and size, then the photo credit | Every editorial and product photograph | Numbering images that are not a real sequence |

## 8. Components

- **Header:**
  - Selvedge edge, then a single static announcement line (no carousel), then the header row.
  - Header row: the Women / Men switch on the left, the wordmark in the centre, and on the right a visible search field, Account, Saved, and a filled Bag with its count.
  - The navigation row below is opaque, never translucent over images. The current section is underlined with a 2 px ink line and `aria-current`.
- **Women / Men switch:**
  - A two-segment control (`role=group`, `aria-pressed`). It scopes the menu, home campaign and collections.
  - The choice is remembered.
  - Search, Saved and the bag span both sides; unisex pieces appear in both.
  - On phones it sits under the header on home and at the top of the menu.
- **Mega menu:**
  - Opens on hover after a short delay, and on click, Enter or Space via a separate chevron button. Closes with Esc.
  - Columns: the category's sub-types with counts, By cloth, Stories, services for that category, and one feature tile.
- **Search:**
  - An overlay with the field focused and the query kept.
  - Scoped suggestions (Women · Coats 5 / Men · Coats 4), cloth, help routes (care, size guide), and results across both sides labelled Women or Men.
- **Product card:**
  - 2 : 3 image, at most 2 woven labels, and a Save button (an icon with an `aria-label`).
  - Name and cloth in two lines; price always visible.
  - Named swatches, with the count in words.
  - Low stock or sold-out status in words.
  - On hover or focus: a second photo and a size row. On touch, a visible "+ Add" button.
- **Filters (collection):**
  - A horizontal toolbar: Size, Colour, Cloth, Fit, Price, Reduced, Sort, and a View 3/4 density toggle.
  - Size is grouped by size system.
  - Multi-select options with counts; applied chips with "Clear all".
  - On phones: a sticky "Filter & sort · n" bar that opens a full sheet with "Show n results".
- **Size selector:**
  - Buttons, not a dropdown, with the size guide link beside them.
  - Selected: filled ink. Low stock: madder corner notch plus "Only 2 left in M".
  - Sold out: dashed and struck, and selecting it offers a back-in-stock alert with no account needed.
  - The main button reads "Select a size" until a size is chosen, then "Add to bag — $1,480".
- **Buttons:**
  - Primary: ink fill, 52–56 px tall, one per view. Hover: deeper ink plus underline.
  - Secondary: thread or ink outline, 44–48 px.
  - Text links are always underlined.
- **Fields:**
  - Label above, never placeholder-only. Helper text below, and an explanation for optional or sensitive fields (phone).
  - Errors: madder border, an icon and a specific sentence.
  - Correct `autocomplete` and `inputmode` attributes.
- **Accordions** (product details): vertical, never tabs. The first section is open.
- **Messages:** a loden success panel (`role=status`). Empty states sit on pattern paper with one primary action.
- **Icons:** 1.3 px strokes on a 20 px grid, square ends, beside a word in the header. Set: search, account, save, bag, size guide, delivery, returns, secure, alterations, repairs, fitting, filter.

## 9. Page blueprints

- **Home:**
  - Asymmetric campaign hero (7/5) with one full-scope call to action ("Shop women's coats"), plus a shop-the-look caption with model size.
  - "The wardrobe": a typographic index of every category with counts.
  - "New this week".
  - One inverse atelier band (the three hand-finishing promises).
  - The cloth library, as swatch cards that work as thematic filters.
  - Journal teasers.
  - Services as one editorial sentence with inline links, not an icon row.
  - Footer: newsletter (no discount codes), literal service links, region and currency.
- **Collection:**
  - Breadcrumb, H1 with count, and a one-line description.
  - Sub-type tabs, filter toolbar and applied chips.
  - Three-column grid of large cards, with one full-width campaign row ("shop the look").
  - "Load more" with a tape-measure progress bar. No infinite scroll.
- **Product:**
  - Breadcrumb plus "Back to results".
  - Gallery of 6: captioned and numbered, with model size, cloth close-up, a film tile with a play control, and the technical flat on pattern paper.
  - Sticky buy box:
    - labels, name and cloth, price, rating;
    - one paragraph of description; style and colour code;
    - named swatches; size buttons and guide; fit note with the true-to-size share;
    - the add button, Save, Book a fitting;
    - dated delivery, a returns summary and the alterations promise;
    - a gift option and a client advisor link.
  - Accordions: Details & fit, Cloth & care (care label), Who made it, Delivery & returns, Reviews.
  - Then:
    - "How it fits", with a fit bar and reviews that give each reviewer's height and size, and a brand reply;
    - "Wear it with" (complete the look);
    - "Other coats to consider" (similar).
- **Size guide drawer:**
  - Views: This coat / Your body / Conversions, plus a cm/in toggle.
  - Flat drawing linked to an A–D table; the model's size row is highlighted.
  - Ease note, a size finder (height, usual size, preferred fit), how to measure, and links to a fitting, an advisor and free exchange.
- **Bag drawer:**
  - "Added to your bag" confirmation.
  - Docket with quantity controls, gift wrap, subtotal, dated delivery and estimated total.
  - Checkout, express pay, "Continue shopping", and the returns line.
- **Checkout:**
  - Dark checkout header with help phone; selvedge steps.
  - Express pay first, then "continue as a guest". Sign-in is optional.
  - About 8 fields, address lookup with a manual fallback, a dated delivery choice (including collecting at the atelier), and payment fields in a separate panel with a padlock.
  - Persistent order docket alongside.
- **Account:**
  - Orders & returns first. Tracking shows six details: date, progress, carrier and number, history, contents and actions.
  - A self-serve return with milestones, the repairs status, and earlier orders.
- **404:** "This page has been unpicked", with a chalk cross on pattern paper, search, and four routes back.
- **Journal:** in a chapter theme. Full-bleed hero, title and standfirst, editorial text at 21 px with a drop cap, a sticky "shop the story" card, a pull quote with a chalk bracket, captioned images, "Pieces in this story" and "Read next".
- **Phone:**
  - Menu with categories first, the switch, and search.
  - Two-column grid with a sticky filter bar.
  - Product page with thumbnails (not dots) and a sticky add bar that is not full width.
  - Full-screen bag with a sticky checkout.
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

## 12. Imagery direction

- **Shoot style:** a consistent backdrop and seasonal set per collection, in natural or soft directional light. Models are captioned with height and size.
- **Shots per product:** front, full length, back or side, a cloth close-up, a short film (16–24 s, no sound), and a technical flat.
- **House grade:**
  - Desaturate about 10%.
  - Lift blacks to about 4.5%, with a gentle highlight roll-off.
  - Split-tone shadows toward loden-black `#1F231C` and highlights toward calico `#F4EFE6`, up to 10% each.
  - Add a fine luminance grain (σ ≈ 1.2%).
- **Mockup photography:** cottonbro studio via Pexels (free licence), in three campaign sets.
  - Rust / autumn: IDs 8358777–8358800.
  - Sage / spring: 8343176–8343195.
  - Slate / winter: 8360764–8360790.
  - Atelier and texture images: 6461169, 5830661, 7998224, 11733651, 7794331, 8465951.
  - Other-store images: 9130691, 8054395, 16309237.
  - Replace all of these with the client's own photography.

## 13. Voice and copy

- **Plain, specific, tactile.** Say what something is made of, where, and why it matters. Write short sentences.
- **Facts over adjectives:** "620 g/m, brushed on both faces", not "luxuriously soft".
- **Full-scope links:** "Shop women's coats", not "Shop now".
- **Policies in plain words, near the decision:** "Free returns within 30 days, collected from your door."
- **House vocabulary always comes with a plain label.** Use "Docket" next to "Bag", and the "Cloth library" also says "Shop by what it is made of". Never use unexplained branded filter names.
- **Copy to avoid:** "Elevate", "timeless essentials", "curated", exclamation marks, emoji, discount-led newsletter pitches.

## 14. Re-skinning for another store

Change three layers. Everything else stays:

1. **Dye book:** swap the named colours, keeping the roles. Check the pairs in §4.3 again.
2. **House voice:** swap the display typeface. The interface face stays.
3. **Motif set:** borrow each slot from how that product is made and sold.

| Slot | Clothing (Selvedge) | Ceramics (Fettle) | Skincare (Stillroom) | Coffee (Chaff) |
|---|---|---|---|---|
| Signature edge | Selvedge, madder thread | Glaze line, celadon | Batch line, amber | Roast line, cherry |
| Fact label | Woven label | Impressed maker's seal | Printed batch label | Ink-stamped lot |
| Variant picker | Cloth swatch, pinked | Glaze test tile | Scent vial | Roast scale |
| Spec card | Care label | Clay & firing card | Ingredient card | Cupping card |
| Hand mark | Tailor's chalk | Underglaze pencil | Botanical pencil | Grease pencil |
| Working paper | Dot-and-cross paper | Kiln-shelf grid | Lab notebook grid | Cupping form |
| Measure | Tape measure | Ruler | Measuring cylinder | Scale in grams |
| House voice | Baskervville | Brygada 1918 | Bona Nova | Castoro |

**Palettes for the three examples** (each checked: ink 12.6 : 1 or better, muted text 6 : 1 or better, borders 3.1 : 1 or better):

- **Ceramics:**
  - Grounds: slip `#E9E6E0`, bisque `#F6F4F0`.
  - Ink: tenmoku `#2B211C`, muted `#5E5249`.
  - Lines: line `#857A70`, thread celadon `#5F7F6E`.
  - Tag: kraft `#D9C9AC`.
- **Skincare:**
  - Grounds: plaster `#EAEBE6`, linen `#F7F7F3`.
  - Ink: bottle `#17261F`, muted `#4D5A52`.
  - Lines: line `#7D877F`, thread amber `#A8641C`.
  - Tag: label `#E6DEC8`.
- **Coffee:**
  - Grounds: steam `#E6E9E8`, cup `#F6F7F6`.
  - Ink: roast `#24160F`, muted `#5C4A3F`.
  - Lines: line `#837A73`, thread cherry `#B23A2E`.
  - Tag: kraft `#D9C4A0`.

## 15. Stand-in content to replace

- Brand name and wordmark (*Tenter*), and the letter-spaced Baskervville wordmark.
- Every product name, price, colour, size range, cloth origin and garment measurement.
- Policies: return window (30 days), free alterations (30 days), repairs, delivery speeds, the express price ($25), cut-off times.
- Dates (shown as late October 2026), docket and order numbers, tracking numbers, the carrier.
- `[YOUR PHONE]`, `[TAX]`, `[AUTHOR]`, `[YEAR]`.
- Reviews and reviewer details, and the ratings (4.8 · 32).
- Currency: USD is shown, but currency is a setting. For INR, check that both typefaces render ₹ correctly; Baskervville's ₹ should be tested at display sizes.

## 16. Open decisions

- The real brand name, logo and photography.
- Market and currency, which decide size systems, tax display and the delivery copy.
- Whether there is a physical atelier or store. Fittings, collection and repairs assume one; remove or rename those if not.
- Free fonts or the paid upgrade slot.
- How visible the archive sale should be. It is currently a madder nav item plus a "Reduced" filter.
