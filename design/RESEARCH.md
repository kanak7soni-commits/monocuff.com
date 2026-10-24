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
