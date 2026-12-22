# shirtgen

Studio flat-lay images of shirts and T-shirts for Stitchford, made from a JSON catalogue until the
products are photographed. Each one lies flat on seamless paper (`#E1E5E2`, falling off about 4% towards the
lower right), lit by one large soft source from the upper left with a fill from the right, and casts
a soft contact shadow below and to the right. The cloth is woven procedurally to the colourway's
hex, so the picture matches the swatch. Construction follows a real size M shirt with a 40 collar,
and a real size M T-shirt.

The same model also draws the technical flat for each product (line-only SVG with the A to D
measures) and a 1200 x 1200 macro swatch for each fabric.

## Run

From the repository root:

```sh
node scripts/shirtgen/shirtgen.mjs      # render (about 4 minutes; writes beside the script)
node scripts/shirtgen/publish.mjs       # check and copy into public/images, record sizes
npm run db:seed                         # load the catalogue with its photographs
```

`shirtgen.mjs` renders the whole catalogue in `catalogue.json`: 10 shirts in 28 colourways and
3 T-shirts in 9, which make 148 product images, 13 technical drawings and 6 fabric swatches. It needs Node 22 and `sharp`
(with libvips, librsvg and mozjpeg), which it loads from the repository's own `node_modules`
(`lib/raster.mjs`). Nothing else is installed and no browser is used. What it writes (`out/`,
`flats/`, `fabrics/`, `sheets/`) is ignored by git: the shop serves the copies in `public/images`.

`publish.mjs` checks every file against `out/manifest.json`, then copies

- `out/<slug>/<colour-slug>-<view>.jpg` to `public/images/products/<slug>/<colour-slug>-<view>.jpg`,
- `flats/<slug>.svg` to `public/images/products/<slug>/flat.svg`,
- `fabrics/<cloth>.jpg` to `public/images/fabrics/<fabric slug>.jpg` (oxford is `oxford-cotton`,
  poplin `cotton-poplin`, jersey `cotton-jersey`; the others keep their name),

and writes each file's width and height into `src/data/images.json` with the credit `Stitchford`
(the store's own images, which the credits page leaves out). The seed (`src/server/data/catalogue.ts`)
names the same files for each colour: front is the main photograph, back the alternate, collar
and cuff the details, and alt text that describes each one. A product or colour added here needs
its entry there too; the colour names must match, since the file names come from them.

```sh
node scripts/shirtgen/shirtgen.mjs --only the-oxford-shirt                 # one product
node scripts/shirtgen/shirtgen.mjs --only the-denim-shirt --views front,cuff
node scripts/shirtgen/shirtgen.mjs --background '#EEF0EE' --shadow 0.6     # another paper, a lighter shadow
node scripts/shirtgen/shirtgen.mjs --scale 18 --collar-top 0.1             # a fuller frame for a 4:5 card
node scripts/shirtgen/shirtgen.mjs --root /tmp/render                      # render elsewhere
node scripts/shirtgen/publish.mjs --root /tmp/render                       # and publish from there
node scripts/shirtgen/shirtgen.mjs --help
```

### Command-line options

| Option | Default | What it does |
|---|---|---|
| `--catalogue <file>` | `catalogue.json` beside the script | The catalogue to render. |
| `--root <dir>` | the script's folder | Where `out/`, `flats/`, `fabrics/` and `sheets/` are written. |
| `--out <dir>` | `<root>/out` | Where the product images go. |
| `--only <slugs>` | all | Comma-separated product slugs. |
| `--views <list>` | `front,back,collar,cuff` | Any of the four views. |
| `--width <px>` | 1600 | Image width; the height is 1.25 x the width (4:5). Scales are given at 1600 and follow the width. |
| `--quality <q>` | 86 | JPEG quality (mozjpeg). Plain cloth is 4:2:0; stripes and pinstripes are 4:4:4 so fine stripes keep clean colour edges. |
| `--cap-kb <kb>` | 280 | A view heavier than this (dense texture, stripes) is encoded once more at the quality a size model predicts for the cap, never below 70. |
| `--background <hex>` | `#E1E5E2` | Paper colour. |
| `--shadow <k>` | 1 | Strength of the contact shadow and of every cast shadow, 0 to 2. |
| `--scale <px/cm>` | 16.3 | Scale of the whole-shirt views at 1600 px. Every shirt uses the same scale. |
| `--collar-top <f>` | 0.165 | Collar top in the whole-shirt views, as a fraction of the height. |
| `--workers <n>` | CPU count (at most 8) | Worker threads. The output does not depend on it. |
| `--no-flats`, `--no-fabrics`, `--no-sheets` | | Skip the technical drawings, the swatches or the contact sheets. |

The same settings can sit in `catalogue.json` under `settings` (`background`, `shadow`, `views`,
`width`, `quality`, `capKB`, `scale`, `collarTop`); the command line wins.

### Catalogue

```json
{
  "settings": {
    "background": "#E1E5E2", "shadow": 1, "views": ["front", "back", "collar", "cuff"],
    "width": 1600, "quality": 86, "capKB": 280,
    "flat": { "ink": "#121816", "accent": "#1A6047", "markerFill": "#FBFCFB" },
    "fabrics": { "oxford": "#BFD3E6", "poplin": "#CFE0EF", "cotton-linen": "#D9CBB0", "denim": "#2D3E5E", "chambray": "#A9BCD3" }
  },
  "products": [
    {
      "slug": "the-striped-oxford",
      "name": "The Striped Oxford",
      "style": { "collar": "button-down", "sleeve": "full", "pocket": "none", "hem": "curved",
                 "fabric": "oxford", "pattern": "stripe", "stripe": { "width": 3, "spacing": 6.4 } },
      "colours": [ { "name": "Blue stripe", "hex": "#F6F6F2", "stripe": "#5B7FB2" } ]
    }
  ]
}
```

Style options (`products[].style`):

| Key | Values | Notes |
|---|---|---|
| `collar` | `button-down`, `spread`, `cuban`, `band` | Button-down: two point buttons and a locker loop on the back. Cuban: one-piece camp collar with open lapels, no band button. Band: the stand alone. |
| `sleeve` | `full`, `half` | Full: single-button cuff, tower placket with its button, two pleats. Half: 3.3 cm turn-up. |
| `pocket` | `none`, `patch`, `two-flap` | Two-flap: pointed flaps with a button and a box pleat on each pocket. |
| `pocketShape` | `square`, `mitre`, `round`, `point` | Default by fabric: oxford mitre, linen round, chambray point, others square. |
| `hem` | `curved`, `straight` | Curved: side gussets, back 2.2 cm longer than the front. Straight: side vents. |
| `fabric` | `oxford`, `poplin`, `linen` (or `cotton-linen`), `denim`, `chambray` | See "Cloth" below. |
| `pattern` | `plain`, `stripe`, `pinstripe` | Stripe defaults to 3 mm on a 7 mm repeat, pinstripe to 1 mm on 8 mm. |
| `stripe` | `{ "width": mm, "spacing": mm }` | Stripe width and repeat (centre to centre). |
| `fit` | `regular`, `boxy` | Default: boxy for a Cuban collar (wider, shorter), otherwise regular. |
| `backPleat` | `box`, `side`, `none` | Default box. |

A T-shirt (`"garment": "t-shirt"`) has a style of its own:

| Key | Values | Notes |
|---|---|---|
| `neck` | `crew` | A rib band, `rib` centimetres wide (1 to 3, default 2). |
| `sleeve`, `hem` | `short`; `straight` | Both hems are sewn with a twin needle. |
| `fit` | `regular`, `relaxed` | Relaxed: wider, with a dropped shoulder and longer sleeves. |
| `fabric` | `jersey` | Knitted (`lib/knit.mjs`): stitches from the right side, loops inside the neck, a 1 by 1 rib. |
| `weight` | 120 to 320 | Grams per square metre, default 180: a heavier jersey folds less. |
| `pattern` | `plain`, `stripe` | Stripes run across the body, 8 mm on a 24 mm repeat. |

Colour options (`products[].colours[]`): `name` (the colour slug is the name lower-cased and
hyphenated: "Light blue" is `light-blue`), `hex` (the cloth, or the ground of a stripe), `stripe`
(stripe colour), and optionally `buttonColour`, `stitchColour` (default: a tone of the cloth; contrast
gold on denim) and `cuffThread` (default madras green `#1A6047`).

## Output

```
out/<product-slug>/<colour-slug>-front.jpg    whole shirt, buttoned, sleeves beside the body
out/<product-slug>/<colour-slug>-back.jpg     yoke and its seam, box pleat (and locker loop), collar from behind, cuffs
out/<product-slug>/<colour-slug>-collar.jpg   close crop of the collar: points, stand, buttons, lapels or band
out/<product-slug>/<colour-slug>-cuff.jpg     full sleeve: the cuff on its own (see below); half sleeve and T-shirt: the sleeve's hem on the garment
out/manifest.json                             every file with its size and SHA-256, product measures (cm, size M)
flats/<product-slug>.svg                      technical drawing, 340 x 440, A chest, B length, C sleeve, D shoulder
fabrics/<fabric>.jpg                          1200 x 1200 macro swatch (60 mm across)
sheets/<product-slug>.png                     contact sheet: every colourway in every view
sheets/crops.png                              1:1 crops: collars, the cuff, each cloth on the shirt, each swatch
```

All product images are 1600 x 2000 JPEGs (4:5). In the whole-shirt views every shirt is at the same
scale (16.3 px/cm) with the collar top at the same height, so a short boxy Cuban shirt and a long
curved-hem shirt compare honestly, and every shirt stays inside the centre 1333 px, so the shop's
current 2:3 card never cuts a sleeve.

In the cuff close-up of a long sleeve, the sleeve enters from the top at about 9 degrees, the cuff button (white, sewn with a madras-green cross) sits on the lower third
left of centre, with the sleeve placket and its small button above and two pleats into the cuff.

## How it works

- `lib/garment.mjs` builds the shirt in centimetres from pattern measurements: body with side
  seams and armholes, yoke, collar (stand, leaves and roll for spread and button-down; the one-piece
  camp collar with lapels; the band), box placket with a band button and six buttons below (six
  placket buttons under a Cuban collar), sleeves, cuffs and plackets, pockets, gussets or vents. Each
  cloth piece carries its grain, so stripes run down the body, along the sleeves and across the
  yoke, cuffs and plackets, and round the collar. Folds, pleats, seams and top-stitching are strokes.
- `lib/tshirt.mjs` builds a T-shirt on the same axes: body, short sleeves, the rib band standing a
  little proud, a taped neck seam, twin-needle hems that roll slightly, and round, soft folds. There
  is no placket, button, yoke or pocket. `lib/knit.mjs` knits its jersey.
- `lib/fabric.mjs` weaves the cloth: oxford (paired warp, white weft, basket heather), poplin
  (fine, smooth, a little sheen), cotton-linen (slubs both ways, creases), denim (3/1 twill, indigo
  warp on an ecru weft, washed towards white on every ridge, gold top-stitching) and chambray (soft
  mottle). The shader is scale aware: whole-shirt pixels get a correctly averaged colour with
  heather and streaks; close-ups and swatches resolve the yarns. Yarn colours are solved so the
  averaged face equals the colourway hex.
- `lib/render.mjs` rasterises the pieces and strokes (librsvg through sharp), builds a height field
  (the laid shirt's soft pillow, raised pieces, folds, seams, stitches, buttons) and lights it: key
  from 10 o'clock at 45 degrees, fill about 1.5 stops under from the right, ambient occlusion and
  soft cast shadows, then the contact shadow on the paper, 4-hole buttons with a thread cross and
  satin-stitched buttonholes, and a 1 px outline of a darker tone so the shape reads on small cards.
  Output is linear light, converted to sRGB with a gentle highlight shoulder and blacks lifted to
  about 3%.
- `lib/flat.mjs` draws the technical flat from the same model with the sleeves held out from the
  body and hidden lines removed; `lib/swatch.mjs` renders the swatches; `lib/sheets.mjs` the contact
  sheets; `lib/worker.mjs` and `lib/job.mjs` run the jobs in worker threads.

## Sizes and time

| Product | Colourways | Images | Average | Smallest to largest |
|---|---|---|---|---|
| The Oxford Shirt | 4 | 16 | 104.8 KB | 57 to 275 KB |
| The Striped Oxford | 2 | 8 | 299.6 KB | 262 to 344 KB |
| The Linen Shirt | 4 | 16 | 170.8 KB | 70 to 271 KB |
| The Band-Collar Linen Shirt | 2 | 8 | 146.5 KB | 73 to 259 KB |
| The Cuban Collar Shirt | 4 | 16 | 63.3 KB | 44 to 80 KB |
| The Striped Cuban Shirt | 2 | 8 | 238.8 KB | 188 to 268 KB |
| The Poplin Shirt | 4 | 16 | 57.2 KB | 51 to 64 KB |
| The Pinstripe Shirt | 2 | 8 | 247.9 KB | 185 to 276 KB |
| The Denim Shirt | 2 | 8 | 190.8 KB | 100 to 294 KB |
| The Chambray Shirt | 2 | 8 | 168.7 KB | 85 to 253 KB |
| The Crew Neck T-Shirt | 4 | 16 | 80.5 KB | 38 to 231 KB |
| The Heavyweight T-Shirt | 3 | 12 | 85.8 KB | 37 to 259 KB |
| The Striped T-Shirt | 2 | 8 | 210.4 KB | 165 to 259 KB |

148 images, 20.2 MB in all. Average per 1600 x 2000 image: **139.7 KB** (budget 200 KB). The
technical drawings are about 11 KB each; the swatches 282 to 832 KB (see Known limits).

Render time for the shirts alone (127 jobs: 112 images, 10 drawings and 5 swatches, on 4
worker threads, 4 CPUs shared with other work on the machine): **173 s** wall clock, contact
sheets included. One product with two colourways takes about 23 s.

## Determinism

There is no clock and no `Math.random`: every random choice comes from a seeded generator keyed by
the product slug, colour name and view, and every noise function is a hash of its coordinates. Two
full renders give byte-identical files. To check a copy of the tool, re-render one product and
compare it with the manifest of the published render:

```sh
node scripts/shirtgen/shirtgen.mjs --only the-striped-oxford --root /tmp/det --no-sheets
node scripts/shirtgen/publish.mjs --root /tmp/det     # refuses any file whose SHA-256 differs
git status public src/data                            # nothing changed: the same bytes
```

Done when the tool moved into this repository: The Striped Oxford's 8 images, its drawing and the
5 swatches came out identical to the SHA-256 sums recorded in `out/manifest.json` by the first
full render. The bytes hold for the same versions of sharp, libvips and mozjpeg; another version
may change the encoding (not the picture), and then the whole catalogue should be rendered and
published again in one go.

## Known limits

- These are stand-ins (DESIGN.md §16): flat-lays drawn from pattern measurements, not
  photographs. No shirt is worn, so there is no drape on a body, no model and no scale against a
  person. Photograph the real shirts before launch.
- Every shirt is drawn in one size (M, a 40 collar). The drawing and the measures in
  `out/manifest.json` are for that size; the shop's size chart and each product's measurements are
  typed separately in the seed and the office.
- The cloth is procedural. Close-ups are cleaner than real shirting (no lint, loose threads or
  uneven dye), the folds are stylised, and stripes match at every seam more perfectly than a
  factory would. A 1 mm pinstripe can shimmer when a browser shrinks the image a long way.
- The four views are fixed: front, back, collar and cuff. A half-sleeve shirt's "cuff" view shows
  the sleeve hem and its turn-up on the shirt, though the file is still named `-cuff.jpg`.
- Stripes are encoded at 4:4:4 so the colour edges stay clean, which makes those products heavier
  (185 to 344 KB a view, above the 200 KB average budget). The swatches are dense macro textures
  at 1200 x 1200 and weigh 282 to 832 KB; the shop serves them through next/image, which resizes
  them for each page, but the files in `public/images/fabrics` are large.
- Rendering is CPU-bound and single-machine: about 3 minutes for the catalogue on 4 workers.
- A colourway is a hex (and a stripe hex). Prints, checks, textured weaves other than the five
  cloths, contrast collars and embroidery are not modelled, nor polo, V-neck or long-sleeve T-shirts.
