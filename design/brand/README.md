# Stitchford brand

The identity chosen for Stitchford (design B, "modern"). STITCHFORD.md §2 summarises it; DESIGN.md
describes how the build uses it. Everything here is the designer's package, with the build's
names added where the code took them.

| File | What it is |
|---|---|
| `logo-wordmark.svg` | The wordmark: "Stitchford" cut from Albert Sans SemiBold, the second o drawn as a four-hole shirt button. One colour (`currentColor`). At least 18 px tall; clear space of one button's width on every side. The build draws it from `src/theme/logo.ts` (`src/ui/Wordmark`). |
| `logo-mark.svg` | The mark: a poplin four-hole button on madras green, on a 32-unit grid so it stays sharp at 16 px. The favicon, the app icons and the social avatar (`scripts/brand/icons.mjs` renders them). |
| `logo-sheet.png` | The wordmark on each ground and at small sizes, and the mark from 512 px down to 16 px. |
| `share.svg` | The 1200 × 630 share image: the cuff edge, the wordmark and "We only make shirts." on the oxford ground, its words outlined from Albert Sans SemiBold so it renders without the font. `scripts/brand/icons.mjs` renders it to `public/images/brand/share.png`. |
| `palette.json` | The named colours, the roles they fill, and every contrast ratio (WCAG 2.2). `tokens` says how `src/theme/tokens.css` takes them. |
| `type.md` | Albert Sans (house) and Schibsted Grotesk (shop): why, the weights, the type scale. |
| `voice.md` | How Stitchford writes, with sample lines. |
| `motifs.md` | Each Selvedge motif re-cut from shirt-making: the cuff edge, the neck label, the running stitch, marker paper, the tape, the cuff ticket. |
| `imagery.md` | The brief for product images and the home hero: 4:5, backdrop, light, crop, the illustration style until photographs. |
| `mock-desktop.png`, `mock-phone.png` | The target look: the home page at 1440 and 390 px. |

Facts in the voice samples and the mocks (Bengaluru, collar sizes, "any three for ₹2,799", 140 g
per square metre, and the mocks' "Free delivery across India") are the designer's stand-ins. Where
they differ from STITCHFORD.md (sizes S to 3XL by chest in inches, "Any 2 shirts for ₹1,799", the
money rules: delivery free from ₹999), STITCHFORD.md wins; DESIGN.md §16 lists the stand-ins to
confirm before launch.
