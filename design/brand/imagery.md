# Stitchford imagery: product images and the home page's photograph

Until the clothes are photographed, every product image is a generated illustration made to one brief, so the
shop looks like one shop and photographs can replace them one for one. The home page and the journal use
free-licence photographs of people, shirts and fabric, credited under each picture.

## Principles

- **The shirt is the colour.** Backdrops are quiet and neutral so a sky Oxford, an olive linen or a pink stripe reads true on a phone. The brand green never fills a background.
- **One product, one image set.** An image shows exactly the shirt sold: same collar, pocket count, button count, cuff and colour. Check each against the garment, not the file name.
- **Colour accuracy beats mood.** Customers compare the picture with the swatch, with marketplace listings and, later, with the parcel. Match each colourway to its swatch hex; white must read white, not cream.
- **Say it is an illustration.** Captions read "Image for illustration purposes only." until the photograph replaces it.

## Format

- **4:5 portrait**, master 1600 x 2000 px (the same file works as an Instagram portrait post).
- The shop's product card is currently 2:3 (`ProductCard.module.css`). Keep the whole garment inside the centre 1333 px of width so a 2:3 crop never cuts a sleeve. Better: set the card to 4:5 for Stitchford; a shirt is about as wide as it is tall, and 2:3 leaves empty backdrop above and below.
- Export WebP or AVIF from the master; give `next/image` the master's width and height.

## Backdrop

- Seamless paper in **oxford deep `#E1E5E2`**, falling off to about `#D3D9D5` at the lower right (a 3 to 4% luminance change, no hue shift). No texture, no floor line, no props.
- Never white (white shirts disappear), never the page ground (the image must sit forward of the page), never the brand green, never a colour per product.

## Light

- One large, soft source from the upper left (about 10 o'clock, 45 degrees), like a north window.
- Fill from the right about 1.5 stops under the key; no rim light, no hard flash, no vignette.
- A soft contact shadow below and to the right of the garment at 10 to 22% opacity, blurred, as a flat-lay casts on paper.

## Crop and scale (product)

- Flat-lay, front view, from directly above. Collar buttoned, placket straight, sleeves angled about 15 degrees out from the body, as if hung.
- Collar top at 9 to 11% from the top of the frame, hem at 88 to 92%; the shirt fills 78 to 84% of the height.
- Every shirt in the range at the same scale, so a Cuban collar (boxy, short) and an office shirt (long, curved hem) compare honestly. Half sleeves keep the same collar height.
- Gallery order, when photographs arrive: front, on-body waist up (no face crop games: chin to mid-thigh), back, the cuff close-up, the fabric up close, the technical flat.

## Illustration style (until photographs)

- Clean vector flat-lay with real fabric cues: one flat colour per colourway, one soft cylindrical shade (about +16% light on the left, -16% on the right), and a fine grain (8 to 12%) so the fabric does not look like plastic.
- Visible construction: topstitching as fine dashes along the hem, placket, pocket and cuff; four-hole buttons (holes on a square, offset a third of the radius); collar points, pocket and pleats where the shirt has them.
- Patterns at true scale: a Bengal stripe is about 3 mm (1/8 in) per stripe; a madras check repeat is 3 to 6 cm. Draw them to scale against a 40 collar, not enlarged for effect.
- Outline at 50 to 60% of a darker tone of the fabric, 1 px at 1600 px wide, so the shape reads on small cards.
- No people, faces, hands or mannequins; no hangers; no logos, text or labels in the image; no extra pockets or buttons.

## The home page's photograph

- **One person, wearing the clothes well.** Waist up, relaxed, against a plain pale wall, in natural light. The
  shirt is the largest area of colour in the frame, in a deep, quiet colour of the range (madras green, navy,
  olive), so it is what a visitor sees first and it sits well with the palette.
- **Format:** 4:5 beside the headline on wide screens; on phones a slightly wide frame (1 : 1.08), full width under the header.
  Keep the head and the whole upper body inside both crops. The office sets the point of the photograph that
  every crop keeps.
- **No text on the photograph.** The headline sits beside it, or below it on phones, with a caption that says what
  is shown and then the photographer.
- **Honest.** Until the photograph shows a Stitchford garment, its caption describes the clothes in general words
  and neither names a product nor links to one: goods must match how they are advertised (E-Commerce Rules 2020,
  rule 7(3)). Once the shop has its own photographs, the caption names the product and links to it.
- Not used: crowds, props with logos, city landmarks, hard flash, heavy colour effects.

## Prompt template for an image model

> A [colour] [garment] in [fabric], laid flat and photographed from directly above, front view, collar buttoned, sleeves angled slightly outward, on seamless pale grey-green paper (#E1E5E2), soft window light from the upper left, soft contact shadow, true-to-life colour, sharp fabric texture, 4:5 portrait.
>
> Avoid: people, mannequin, hanger, props, text, logo, watermark, extra pockets or buttons, heavy wrinkles, vignette, warm colour cast, coloured background.

## Grade (to match the photographs later)

Neutral white balance (no warm cast), desaturate about 5%, lift blacks to about 3%, gentle highlight roll-off, a fine luminance grain (sigma about 1%). Swatches are photographed from the real fabric at the same scale and light.

## Alt text and captions

Alt text says what is in the frame: "Oxford button-down shirt in sky blue, laid flat, front view". Captions follow Selvedge: what the frame shows, then the model's height, chest and size once there are models, then the credit.
