# Research behind Selvedge

These are condensed findings from three research tracks run on 24 October 2026. Each one points to the design decision it shaped. Figures from Baymard and NN/g come from their public articles; some differ between benchmark editions, and older sources are noted where relevant.

## 1. What separates top-tier fashion sites from template sites

About 30 live sites were inspected, including their CSS and screenshots: SSENSE, Aimé Leon Dore, Phoebe Philo, Bode, Story mfg., Lemaire, Toteme, Our Legacy, Casablanca, Drake's, Studio Nicholson, Margaret Howell, Paloma Wool, Le Labo, Buly 1803, Marine Serre, Wales Bonner, Khaite, Acne Studios, Loewe, Hermès and Nanushka.

**Patterns, and what Selvedge does with each:**

| Pattern | Selvedge decision |
|---|---|
| Type has fixed roles: a utility sans plus one "voice" face used sparingly. The luxury tier uses classic book faces set precisely: Lemaire uses Garamond Premier, Khaite uses Galliard, Paloma Wool uses Minion. | Baskervville plus Schibsted Grotesk |
| Ink and paper are tinted, almost never #000 on #fff. Paloma Wool's ink is navy-black `#000031`. Drake's and Casablanca use a brand colour as ink. | Indigo ink on chambray |
| The interface stays neutral and the photography supplies the colour, shot on a consistent set. | One house grade; collections shot as seasonal sets |
| Product metadata is treated as content: style and colour codes (Lemaire), process tags (Story mfg.), maker credits (Margaret Howell), garment history (Bode). | Style/colour code line, care label, "Who made it" |
| A house vocabulary. | Cloth library, docket, fittings and repairs, always with plain labels |
| Sizing is where premium sites earn trust: several models with heights, conversion tables, fit sliders, "Select a size" until chosen. | All adopted |
| Restraint (0 px radius, hairlines, no shadows) is now table stakes, so it does not make a site distinctive. | Distinctiveness comes from palette, type, finishing details and copy |

**Avoid in 2025–26:**
- Giant footer wordmarks.
- Black-and-white sites with tracked-caps navigation and a 50/50 hero.
- Stacked entry pop-ups.
- Preloaders, custom cursors, WebGL hover effects and marquees.
- "Elevate your everyday" copy.

## 2. The "AI-generated" look and how to avoid it

**First generation:**
- Inter or Roboto as the brand voice.
- Purple-to-indigo gradients.
- A centred hero, then a badge, two buttons, a logo row and three icon cards.
- Identical rounded cards with soft shadows; a coloured left border on cards.
- Glass effects, bento grids and emoji icons.
- Fade-up on everything.
- Invented statistics.

**Second generation:**
- A cream background (about #F4F1EA) with a high-contrast serif and a terracotta accent.
- Near-black with one acid accent.
- Tracked caps labels above every heading.
- "A · B · C" meta strings.
- Mono micro-labels.
- An arrow on every link.
- 01/02/03 markers on things that are not a sequence.

Pantone's Colour of the Year 2026, *Cloud Dancer* (#F0EEE9), is effectively identical to that cream: 1.03 : 1 contrast between them.

**Counter-moves:**
- Take the palette from something true about the product.
- Vary shape by hierarchy.
- Put tabular data in real tables.
- Use one memorable element and one planned motion.
- Use real photography and real copy.
- Design every state: empty, sold out, error and back in stock.

Sources:
- https://www.claude.com/blog/improving-frontend-design-through-skills
- https://github.com/anthropics/claude-code/blob/main/plugins/frontend-design/skills/frontend-design/SKILL.md
- https://joinreboot.org/p/ins-outs-2026
- https://www.thefashionlaw.com/remember-blanding-well-websites-are-all-starting-to-look-the-same-too/

## 3. Typography

**Faces to avoid,** by Google Fonts popularity:
- #2–#8: Inter, Roboto, Montserrat, Open Sans, Lato, Poppins, DM Sans and Outfit.
- #19–#59: EB Garamond, Space Grotesk, Playfair Display, Cormorant Garamond, Instrument Serif, Fraunces, Geist and Bricolage Grotesque.

**Chosen and considered:**
- **Baskervville** (ANRT revival). OFL. Chosen as the house voice after rendering it against Castoro, Brygada 1918, Bona Nova, Source Serif 4, Ibarra Real Nova, Hedvig Letters Serif, Gloock, Libre Caslon Display and Sorts Mill Goudy.
- **Schibsted Grotesk**, OFL. Chosen as the shop voice after rendering it against Hanken Grotesk, Familjen Grotesk, Host Grotesk, Albert Sans, Funnel Sans, Golos Text, Public Sans, Archivo, Instrument Sans and Geologica.
- **Paid upgrade:**
  - **Sastre** (NM Type, 2026): a text serif drawn from tailor's chalk marks, with stitch glyphs. Display cuts are not yet released.
  - **Die Grotesk** (Klim).
- **Fontshare licence caution:** the ITF Free Font License forbids redistribution, so it is a poor fit for a template shipped to many clients.

## 4. Colour direction

**Forecasts:**
- Pantone 2026 *Cloud Dancer* (11-4201).
- WGSN × Coloro 2026 *Transformative Teal*.
- WGSN × Coloro 2027 *Luminous Blue*.
- WGSN A/W 27/28 key colours include Russet and a Deep Green "alternative to black".
- Runways in F/W 26 are built on grey and brown, with bottle green, ochre and cobalt.

**Takeaways:**
- Neutrals do 80–90% of the work, with one owned accent.
- The ink should be a hued colour.
- The sale colour should stay separate from the brand accent.

**Grounds tested next to the graded photography:**

| Ground | Result |
|---|---|
| Calico cream | Read as the second-generation cliché |
| Stone | Calm but plain |
| Chambray | Chosen: complementary to the warm rust and olive photographs, and harmonious with the sage and slate sets |

## 5. UX constraints the design honours (Baymard / NN/g / WCAG 2.2)

**Navigation and search:**
- No desktop hamburger (NN/g: discoverability fell by more than 20%).
- Mega menus open on hover delay and on click or keyboard, and are opaque.
- The current section is highlighted; 66% of sites, and 94% on mobile, fail this.
- Search is a visible field and the query is kept on the results page.
- No-results pages are never a dead end.

**Homepage:**
- No auto-rotating hero carousel.
- Full-scope link text; 58% of mobile homepages fail this.
- Editorial images link to every product shown.

**Collection page:**
- Price always visible, never hover-only.
- Several images per card.
- Colour variants on one card, with named swatches.
- Size filter grouped by size system.
- Applied filter chips and "Clear all".
- "Load more" with a count instead of infinite scroll.
- On mobile, a sticky "Filter & sort".

**Product page:**
- The model's height and size worn.
- Size buttons, not a dropdown; 57% of sites still use dropdowns.
- Sold-out sizes visible, with "Notify me" and no account needed.
- Size guide next to the sizes, with cm/in, conversions and how to measure. 83% of desktop apparel sites give insufficient size information.
- Size finder.
- Accordions, not tabs.
- Dated delivery and a returns summary near the button: 64% of users look for shipping cost there, and 60% look for returns info.
- Two separate rails, "complete the look" and "similar".
- Wishlist without an account.
- Gift options.

**Bag and checkout:**
- The add-to-bag confirmation shows the item, size, colour, subtotal and both next steps.
- Quantity uses +/− buttons.
- The coupon field sits behind a link.
- Guest checkout is the most prominent option.
- About 7–8 fields; labels above the fields.
- Address lookup.
- Specific inline errors.
- Phone number explained; over 70% of users are reluctant to give one.
- Delivery shown as dates.
- Card fields set apart with a padlock.
- Main reasons people abandon a purchase:
  - extra costs, 40%;
  - slow delivery, 20%;
  - not trusting the site with a card, 19%;
  - forced account creation, 18%.

**Account:** order tracking shows six details; only 33% of sites provide all six. Returns are self-serve with milestones.

**Mobile:**
- Targets at least 44 px.
- One sticky call to action per page.
- Product photos use thumbnails, not dots; 76% of sites use dots, which cause mis-taps.

**Performance and motion:**
- The hero or main product image is the LCP element: never lazy-load it, and give it `fetchpriority="high"`.
- Reserve every image's aspect ratio.
- Motion between 100 and 500 ms.
- No scroll-triggered text reveals or scroll-jacking.
- Farfetch saw about −1.3% conversion per extra 100 ms of LCP.

**Key sources:**
- https://baymard.com/blog/ecommerce-ux-best-practices
- https://baymard.com/blog/apparel-size-information
- https://baymard.com/blog/current-state-ecommerce-product-page-ux
- https://baymard.com/research-articles/current-state-of-checkout-ux
- https://baymard.com/blog/2021-luxury-ecommerce-benchmark
- https://www.nngroup.com/articles/luxury-principles-ecommerce-design/
- https://www.nngroup.com/articles/mega-menus-work-well/
- https://www.w3.org/TR/WCAG22/
- https://web.dev/case-studies/farfetch

## 6. Second round: expert critique and the India move

After the first edition, eight independent reviews looked at every board. Each review took one lens:
- art direction;
- conversion and UX;
- accessibility and consistency;
- India market and locale;
- three copy reviews (shop pages, other pages, system boards);
- completeness.

Together they raised 507 findings.

**Overall verdict:** the concept is distinctive and well above template level, but the first edition was not yet best-in-class. The gaps were in finishing, not in the idea:

- **Photography.** One photo stood for two products. Some captions did not match their frames. Two models carried the whole women's catalogue, and grid framing was inconsistent.
- **Typesetting.** Tabular figures were applied to whole price rows. In Schibsted Grotesk the tabular comma is digit-wide, so prices printed as "$1 , 480"; Indian grouping would double the fault.
- **Commerce layer.** It was built for the US: USD, sales tax added at checkout, a US address form, Apple Pay and PayPal, and UPS.
- **Copy.** Internal design names reached customers ("Docket", "Cloth library", "Winter, in slate"). There were template variables ("[YOUR PHONE]"), interface-describing labels ("S selected", "letter sizes"), and a few mannered lines ("for the long weather"). These are exactly the "AI wording" the client flagged.
- **Consistency.** There were four footers, five product-card variants, and blank bands under several pages.
- **Contradictions:**
  - A Wool filter showed cotton coats.
  - A step indicator included a Review step that did not exist.
  - "Select a size" did nothing.
  - "Start a return" appeared outside the return window.
  - The care label said cashmere for a wool coat.
- **Missing screens:** order confirmation, sign-in, wishlist, payment states, return request and the phone filter sheet.

**What the second edition changed in response:** see the "What changed" note at the top of DESIGN.md, and §12 (India commerce) and §13 (voice and glossary) there.

**Facts checked during this round:**

- **Fonts.** Checked with the Google Fonts API and the font files. Schibsted Grotesk contains the rupee sign (U+20B9); Baskervville, roman and italic, does not. All amounts are therefore set in Schibsted Grotesk.
- **GST.** Apparel above ₹2,500 a piece is taxed at 18% and up to ₹2,500 at 5%, as revised by the 56th GST Council (effective 22 September 2025). Indian retail prices are displayed inclusive of GST (MRP).
- **UPI** has a ₹1,00,000 per-transaction limit for ordinary merchant payments. The order sizes in this store sit around that line, so the design leads with UPI where it is allowed and shows card, net banking and EMI everywhere.
- **Consumer Protection (E-Commerce) Rules 2020.** The seller's legal name, address, customer care and a Grievance Officer must be shown. Product listings must show country of origin.
- **Legal Metrology (Packaged Commodities) Rules.** Pre-packaged goods sold online declare the manufacturer or marketer, MRP inclusive of all taxes, net quantity and consumer care details.
- **DPDP Act 2023.** Marketing consent must be freely given, which means no pre-ticked boxes.
- **Diwali 2026** falls on Sunday 8 November, which sets the gifting cut-off shown in the mockups.

**Key sources for this round:**
- UPI limits after the September 2025 NPCI circular: higher caps apply only to listed categories, so general retail stays at ₹1,00,000 per transaction.
  - https://www.outlookmoney.com/banking/npci-changes-upi-transaction-limits-for-key-categories-from-september-15-2025-know-the-details
  - https://www.newsonair.gov.in/npci-raises-upi-person-to-merchant-transaction-limit-to-%E2%82%B95-lakh
- GST on apparel above ₹2,500 a piece rose to 18% from 22 September 2025:
  - https://www.outlookbusiness.com/news/garments-priced-above-25k-to-be-costlier-will-hurt-middle-class-affordability-industry-bodies
  - https://www.bajajfinserv.in/gst-on-clothes
- Diwali 2026 falls on 8 November: https://www.smartpuja.com/blog/diwali-2026-date
- Glyph coverage: https://fonts.google.com/specimen/Schibsted+Grotesk and https://fonts.google.com/specimen/Baskervville
- Rules cited by name; check the current texts with the client's counsel:
  - Consumer Protection (E-Commerce) Rules 2020.
  - Legal Metrology (Packaged Commodities) Rules 2011.
  - Digital Personal Data Protection Act 2023.
