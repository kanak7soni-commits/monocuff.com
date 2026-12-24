# Stitchford brand

The identity of Stitchford. STITCHFORD.md §2 summarises it and DESIGN.md describes how the build uses it.

**The idea.** A ford is a crossing, and a stitch crosses from one piece of fabric to the next and joins
them. One thread therefore crosses the whole name, and in the icon an S crosses the edge between two
fabrics. The same row of stitches finishes the top of every page, as topstitching finishes the edge of a
garment. Nothing in the identity belongs to one kind of clothing, so it holds for shirts, T-shirts and
whatever Stitchford sells next.

| File | What it is |
|---|---|
| `logo-wordmark.svg` | The wordmark: "stitchford" in lower case on Albert Sans SemiBold. One thread crosses the name at the height of the small letters: it passes behind s, i, c, h, o and d, and comes to the front as the crossbar of t, t and f and the arm of r. One path in one colour (`currentColor`). At least 18 px tall; clear space of one x-height (17 of the drawing's 24 units) on every side. The build draws it from `src/theme/logo.ts` (`src/ui/Wordmark`). |
| `logo-mark.svg` | The icon from 16 to 48 px: an S in sky crossing the edge between madras green and madras green deep. Drawn on a 32-unit grid, so the edge falls between two rows of pixels at 16 px. |
| `logo-mark-large.svg` | The icon from 64 px: the same drawing with a row of sprig stitches along the edge, stopping either side of the S. |
| `logo-mark-maskable.svg` | The icon for launchers that crop to a circle or a rounded square: the S inside the middle 80 %, the two greens and the stitches running to every edge. |
| `logo-label.svg` | The woven neck label: the name in ink on sky, madras-green stitches running up to it from both sides. For the label maker and for packaging. |
| `logo-sheet.png` | The wordmark on each ground and at small sizes, the icon from 256 px down to 16 px, and both in use. |
| `share.svg` | The 1200 × 630 share image: the stitched edge, the wordmark and "Menswear, made in India", its words outlined so it renders without the font. |
| `palette.json` | The named colours, the roles they fill, and every contrast ratio (WCAG 2.2). `tokens` says how `src/theme/tokens.css` takes them. |
| `type.md` | Albert Sans (house) and Schibsted Grotesk (shop): why, the weights, the type scale. |
| `voice.md` | The writing standard: how Stitchford addresses its customers and staff, the preferred terms, and approved lines. |
| `motifs.md` | Each detail of the design system as Stitchford draws it: the stitched edge, the neck label, the underlined word, marker paper, the tape, the price ticket. |
| `imagery.md` | The brief for product images and the home page's photograph. |
| `public/images/brand/wordmark-email.png` | The wordmark at the head of the shop's emails: three times the size it is shown at (138 by 24 px), as mail programs do not draw SVG, and on the panels' light colour, as one that turns an email dark leaves its pictures as they are. |
| `mock-desktop.png`, `mock-phone.png` | The home page as built, at 1440 and 390 px. |

`scripts/brand/icons.mjs` renders the favicon, the app icons and the share image from these files. Run it
after changing any of them. They are the shop's until its owner uploads a logo, an icon or a picture for
shared links (Settings, Store details).

## Using the logo

- **In sentences the name is Stitchford**, with a capital S. Only the drawn wordmark, addresses
  (stitchford.com) and technical names are in lower case.
- One colour at a time: ink on light grounds, the inverse text colour on dark ones. Never red, never an
  outline, a shadow, a gradient or a photograph inside the letters.
- Do not set the name in another typeface in place of the drawing, stretch it, tilt it or add a line of
  text to it. The icon never stands beside the wordmark in one row.
- The icon is for small square places: browser tabs, home screens and social profiles.

## Before the first large order of labels or packaging

- Order one woven sample of `logo-label.svg` at its real size: the thread between the letters is the finest
  detail, and it must stay clear in the weave.
- Ask a trademark attorney to search the name and the icon in classes 25 (clothing) and 35 (retail). An S in
  a square is common, so register the wordmark first.
