# Stitchford type

Two voices, as Selvedge requires. The house voice changes; the shop voice stays.

| Role | Google Fonts family (exact) | next/font import | Weights and styles | Used for |
|---|---|---|---|---|
| House | **Albert Sans** | `Albert_Sans` | Load as variable (`wght` 100 to 900, roman and italic). Use 600 for display, h1 and h2; 500 for product names, h3 and card names; 400 italic for the fabric line under a product name; 400 roman for editorial text at 20 px and up. | Headings, product names, editorial text. Never an amount. The wordmark is cut from Albert Sans SemiBold (600). |
| Shop | **Schibsted Grotesk** (unchanged) | `Schibsted_Grotesk` | Variable (`wght` 400 to 900, roman and italic); in use 400, 500, 600. Subsets `latin` and `latin-ext` (the rupee sign is served in `latin-ext`). | Navigation, every price and amount, sizes, forms, buttons, body text below 20 px, all UI. |

Both are SIL Open Font Licence. Albert Sans: "Copyright 2021 The Albert Sans Project Authors (https://github.com/usted/Albert-Sans)", version 1.025. Schibsted Grotesk: "Copyright 2023 The Schibsted-Grotesk Project Authors", version 1.100.

## Why these two

**Albert Sans for the house.** A geometric sans with level, square-cut crossbars and a near-circular o and c, so one thread can cross the wordmark from bar to bar in a straight line, and headings and logo come from the same hand. It is exact without being cold: open counters, plain terminals, nothing quirky, which suits shirts at ₹600 to ₹1,200 better than a luxury serif. It has a true italic, which keeps Selvedge's two-line product name working with no component change ("Oxford button-down" in roman, "in two-ply cotton Oxford" in italic beneath). It is not on the avoid list (Inter, Poppins, Montserrat, Space Grotesk and the serif defaults). SemiBold holds up at 34 px on a phone and at 60 to 80 px on a desktop hero.

**Schibsted Grotesk stays for the shop.** DESIGN.md section 15 says the interface face stays, and it already carries every price in the build. It is a sturdy grotesque with tabular figures for sizes and order numbers. Against Albert Sans the pair contrasts round and open (house) with upright and compact (shop), so headings and the shop counter still read as two voices without a serif.

**Rule kept:** amounts are always set in Schibsted Grotesk. Albert Sans does contain U+20B9 (glyph "indianrupee"), but keeping every amount in one face keeps prices identical everywhere and keeps the tabular-figure rules in DESIGN.md section 5.2 true.

## Proof: the shop face has U+20B9

Checked with opentype.js 1.3.4 (`font.tables.cmap.glyphIndexMap[0x20B9]`) on the files Google Fonts serves (the designer's check script, kept with the design work):

| File | U+20B9 maps to |
|---|---|
| Schibsted Grotesk Regular, TTF from fonts.gstatic.com | glyph 461, "uni20B9" |
| Schibsted Grotesk Medium, TTF | glyph 461, "uni20B9" |
| Schibsted Grotesk SemiBold, TTF | glyph 461, "uni20B9" |
| Schibsted Grotesk `latin-ext` subset, WOFF2 as browsers and next/font receive it (variable, wght 400 to 900) | glyph 212, "uni20B9" (unicode-range includes U+20AD-20C4) |
| Albert Sans Regular, Medium, SemiBold, Italic, Medium Italic | glyph 349, "indianrupee" (not used for amounts) |

The WOFF2 was decompressed with wawoff2 before the cmap check. Drop `latin-ext` from the shop face's subsets and the ₹ falls back to a system font: keep it.

## Scale for Albert Sans

Albert Sans SemiBold sets wider and darker than Baskervville at the same size, so the house sizes step down by about one notch. Line heights and the 390 to 1440 px fluid ramp stay as in `tokens.css`.

| Token | Desktop / phone (px) | Weight | Tracking |
|---|---|---|---|
| display (home hero) | 80 / 44 | 600 | -0.025em |
| h1 | 56 / 34 | 600 | -0.02em |
| product-name h1 | 44 / 30 | 600 | -0.015em |
| h2 | 36 / 28 | 600 | -0.015em |
| h3 | 26 / 21 | 500 | -0.01em |
| card name | 19 / 16 (15 in the phone mock's three-across New in teaser) | 500 | -0.005em |
| card fabric line | 15 / 13, italic (12.5 in that teaser) | 400 | 0 |
| editorial | 20 / 18 | 400 | 0 |
| body, small, label | unchanged, Schibsted Grotesk | | |

Sentence case everywhere. Capitals only on neck labels, set in Schibsted Grotesk 500 at 11 px with 0.09em tracking as now. The name is "Stitchford" wherever it is typed; only the drawn wordmark is in lower case.

## Changes in the build

- `src/theme/fonts.ts`: `houseFont = Albert_Sans({ subsets: ['latin'], weight: 'variable', style: 'normal', display: 'swap', variable: '--font-house', fallback: ['system-ui', 'Segoe UI', 'Helvetica Neue', 'Arial', 'sans-serif'] })`. `shopFont` unchanged. The italics of both are in `src/theme/italics.ts` with `preload: false`: many pages have no italic word, so a phone does not fetch them for nothing.
- `src/theme/tokens.css`: the house stack falls back to sans, not Georgia: `--font-house-stack: var(--font-house-face), system-ui, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;` and the house sizes above.
- The header, menu, drawers, checkout header and footer render `logo-wordmark.svg` (inline, `fill="currentColor"`, `aria-label` "Stitchford, home" on the link) instead of the letter-spaced text wordmark; the `--tracking-wordmark` tokens then fall out of use. Header height: 27 px on desktop, 21 px on phones, never under 18 px.
