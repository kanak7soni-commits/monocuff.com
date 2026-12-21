/**
 * Journal stories, served at /journal/[slug]: three shirt guides (STITCHFORD.md §8), on how a shirt
 * should fit, on choosing between Oxford, poplin and linen, and on caring for cotton and linen.
 * Text is set in the house face, so it never carries an amount in rupees: prices appear only in the
 * product cards the renderer adds for `product` blocks and "Shop the story". Reading times are
 * worked out from the text.
 *
 * What the guides say about the cloths and the cut is the catalogue's (src/server/data/catalogue.ts:
 * the weaves, weights and blends, the fit lines and the ease of each fit), and what they say about
 * washing and ironing follows the care label every shirt carries, so no advice here contradicts a
 * care symbol. Each opens with an editorial photograph of shirts or shirt cloth (STITCHFORD.md §4.5,
 * scripts/images/grade.mjs), whose caption ends with the photographer's name; inside are the
 * technical drawing and the cloths' swatches, whose captions say they are illustrations.
 */

import { startingFacts, type FactValues } from '@/lib/site/facts'
import { readingMinutes } from './text'
import type { Block, JournalStory } from './types'

/** The journal's author: a stand-in (DESIGN.md §16). */
const AUTHOR = 'Meera Iyer'

/** The journal page's title, description and introduction, with each fact's value from `f`. */
export function journalIndexWith(f: FactValues) {
  return {
    title: 'Journal',
    description: `Guides from ${f.name}: how a shirt should fit, choosing between Oxford, poplin and linen, and caring for cotton and linen.`,
    intro: 'Plain guides to how a shirt should fit, which cloth to choose and how to look after it.',
  }
}

export const journalIndex = journalIndexWith(startingFacts)

/**
 * The journal's stories, newest first. Their words hold no facts (policies are linked, not
 * stated), so the same stories serve as today's and as the starting content stored for the office.
 */
export function buildJournalStories(): JournalStory[] {
  /* ---------------------------------------------------------------------------------------- */
  /* How a shirt should fit                                                                     */
  /* ---------------------------------------------------------------------------------------- */

  const fitBlocks: Block[] = [
    {
      type: 'p',
      text: 'A shirt that feels wrong is usually wrong in one of five places: the shoulder, the chest, the sleeve, the collar or the length. Check them in that order, because it runs from the hardest to live with to the easiest. A sleeve that is a little long can be rolled back; a shoulder seam in the wrong place stays there.',
    },

    { type: 'h2', text: 'The shoulder seam', id: 'shoulder' },
    {
      type: 'p',
      text: 'Start here. In a regular fit, the seam where the sleeve meets the body should sit on the edge of your shoulder, where the bone ends and the arm begins. If it falls onto your upper arm, the shirt is too big across the back. If it sits up on the shoulder and pulls when you reach forward, it is too small.',
    },
    {
      type: 'p',
      text: 'Our Cuban collar shirts are the exception, by design. They are cut boxy, with a dropped shoulder, so the seam sits a little below the point of the shoulder and the sleeve hangs loose. That is how they are meant to look, open at the neck and worn untucked.',
    },
    {
      type: 'quote',
      text: 'Start with the shoulder seam. If it sits on the edge of your shoulder, the rest usually follows.',
    },

    { type: 'h2', text: 'The chest', id: 'chest' },
    {
      type: 'p',
      text: 'Button the shirt and stand naturally. The front should lie flat, with no creases fanning out from the buttons and no gaps between them. Then reach forward, as if for a steering wheel: the back should move with you without straining across the shoulder blades.',
    },
    { type: 'product', slug: 'the-oxford-shirt' },
    {
      type: 'p',
      text: 'A shirt needs room to move in, so it always measures more than the chest it fits. Our regular fit is 5 to 9 cm bigger than that chest, all the way round, in every size: enough to sit easily without billowing when it is tucked in. The relaxed Cuban collar shirts are 9 to 13 cm bigger, for an easy, boxy shape.',
    },

    { type: 'h2', text: 'The sleeve', id: 'sleeve' },
    {
      type: 'p',
      text: 'With your arms by your sides, a full sleeve should end where your wrist meets your hand, so that the cuff just covers the wrist bone. Bend your arm and reach forward: the cuff will draw back a little, but it should not ride halfway up your forearm. Buttoned, the cuff should sit close enough not to slide down over your hand.',
    },
    {
      type: 'p',
      text: 'Half sleeves, on the Cuban collar shirts, end about halfway down the upper arm, roughly 23 cm from the shoulder seam.',
    },

    { type: 'h2', text: 'The collar', id: 'collar' },
    {
      type: 'p',
      text: 'Our shirts are sized by the chest, not the collar, so check the collar when a shirt arrives. Button it to the top: you should be able to slide two fingers between the collar and your neck. With room for only one, a tie will feel tight by the afternoon. With room for four, the collar will crumple under a tie. If you never button the top, a little extra room does no harm.',
    },
    {
      type: 'p',
      text: 'A button-down collar is meant to roll softly over its buttons, with or without a tie. A spread collar sits flatter and is made for one. A Cuban collar lies open and has no top button at all, and a band collar has a short band where the collar would be.',
    },

    { type: 'h2', text: 'The length', id: 'length' },
    {
      type: 'p',
      text: 'A shirt with a curved hem, like our Oxford, poplin and linen shirts, is long enough to stay tucked in when you sit down or reach up. Tuck one in and raise your arms above your head: it should stay put. Worn untucked, the same shirt should end around the middle of your trouser fly. If it covers your seat, keep it for wearing tucked in.',
    },
    {
      type: 'p',
      text: 'The Cuban collar shirts have a straight hem and are a few centimetres shorter, because they are cut to be worn over your trousers.',
    },

    { type: 'h2', text: 'Measuring yourself', id: 'measuring' },
    {
      type: 'p',
      text: 'You need a soft tape measure and, if you can, someone to help. Wear a vest or a thin T-shirt and stand relaxed, breathing normally.',
    },
    {
      type: 'p',
      text: 'Measure around the fullest part of your chest, under the arms and across the shoulder blades, keeping the tape level and snug but not tight. Find that figure in the Fits chest column of our [size guide](/help/size-guide). Each size is named for the chest it fits, in inches: a 40 inch chest is M (40), and a 42 inch chest is L (42).',
    },
    {
      type: 'p',
      text: 'If you are between two sizes, take the larger one in a regular fit. In the relaxed Cuban collar shirts, take your usual size, or one down for a closer fit.',
    },

    { type: 'h2', text: 'Measuring a shirt you own', id: 'shirt-you-own' },
    {
      type: 'image',
      layout: 'aside',
      src: '/images/products/the-oxford-shirt/flat.svg',
      alt: 'Technical drawing of the Oxford Shirt from the front, marked A for chest, B for length, C for sleeve and D for shoulder',
      title: 'Four points.',
      caption: 'The same letters mark the measurements on every product page.',
    },
    {
      type: 'p',
      text: 'The surest guide is a shirt that already fits you well. Button it, lay it flat on a table and smooth it out, then measure it at the four points every product page gives:',
    },
    {
      type: 'list',
      items: [
        'A, chest: straight across the front, from one armpit seam to the other. Double it for the measurement all the way round.',
        'B, length: from the seam under the collar, at the centre of the back, down to the hem.',
        'C, sleeve: from the shoulder seam to the end of the cuff, or to the hem of a half sleeve.',
        'D, shoulder: across the back, from one shoulder seam to the other.',
      ],
    },
    {
      type: 'p',
      text: 'Compare your figures with the product page. Within a centimetre or two is a match. A shirt that is more than that bigger or smaller at A or D will feel different from the one you measured.',
    },

    { type: 'h2', text: 'If it does not fit', id: 'exchanges' },
    {
      type: 'p',
      text: 'It happens, even after careful measuring. Exchanging a shirt for another size is free, and we collect the first one from your door: [returns and exchanges](/help/returns) explains how.',
    },
  ]

  const fit: JournalStory = {
    slug: 'how-a-shirt-should-fit',
    href: '/journal/how-a-shirt-should-fit',
    title: 'How a shirt should fit',
    description:
      'Where the shoulder seam should sit, how much room the chest needs, the right sleeve and length, and how to measure yourself for a shirt.',
    standfirst: 'Five things to check in the mirror, and how to measure yourself so the right size arrives the first time.',
    category: 'Fit',
    side: 'men',
    readMinutes: readingMinutes(fitBlocks),
    author: AUTHOR,
    date: '2026-10-16',
    hero: {
      src: '/images/editorial/fastening-a-shirt-cuff.jpg',
      alt: 'A man in a white shirt fastening a turned-back double cuff, seen from the collar down',
      title: 'The cuff.',
      caption: 'A full sleeve ends where the wrist meets the hand.',
    },
    blocks: fitBlocks,
    productSlugs: ['the-oxford-shirt', 'the-poplin-shirt', 'the-cuban-collar-shirt'],
    readNext: 'oxford-poplin-or-linen',
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Caring for cotton and linen                                                                */
  /* ---------------------------------------------------------------------------------------- */

  const careBlocks: Block[] = [
    {
      type: 'p',
      text: 'Every shirt we make carries the same six symbols on its care label: machine wash at 30 °C, do not bleach, do not tumble dry, line dry in shade, iron at medium heat and do not dry clean. They are worth following exactly. This guide explains why each one is there, and adds what a label has no room for.',
    },

    { type: 'h2', text: 'Washing', id: 'washing' },
    {
      type: 'p',
      text: 'Wash at 30 °C. Cotton and linen shrink most in hot water, and colours fade faster; at 30 °C a good detergent still cleans a shirt that has been worn for a day. Use a cotton programme with a gentle spin, and leave the drum a third empty: shirts come out less creased when they have room to move.',
    },
    {
      type: 'p',
      text: 'Before washing, undo every button, the cuffs and the collar points of a button-down included, so the buttonholes do not stretch. Wash whites with whites and darks with darks, and turn dark shirts inside out. Indigo runs at first, so wash a new denim shirt, [the Denim Shirt](/products/the-denim-shirt) included, on its own and inside out for its first few washes.',
    },
    {
      type: 'p',
      text: 'The collar and cuffs take the most dirt. Rub a little liquid detergent into the inside of the collar and along the cuff edges before the shirt goes in, and they come out clean without scrubbing.',
    },
    {
      type: 'p',
      text: 'Do not bleach, even a white shirt. Bleach weakens cotton and linen fibres, and the care label rules it out. A white shirt stays white by being washed soon after it is worn, with other whites, at the right temperature.',
    },

    { type: 'h2', text: 'Drying', id: 'drying' },
    {
      type: 'p',
      text: 'Take the shirt out as soon as the machine stops, give it a firm shake and hang it on a hanger, buttoned at the top and in the middle, with the collar and the seams pulled straight. Most creases fall out as it dries, linen’s especially.',
    },
    {
      type: 'p',
      text: 'Dry it in the shade. Strong sun fades colour quickly, dark shirts and indigo above all. A fan or a breezy balcony dries a shirt in a few hours. In the monsoon, dry it indoors under the fan, and make sure it is completely dry before it goes into a cupboard.',
    },
    {
      type: 'p',
      text: 'Do not tumble dry. A dryer is the surest way to shrink a cotton or linen shirt, and its heat sets creases that are hard to iron out.',
    },

    { type: 'h2', text: 'Ironing', id: 'ironing' },
    {
      type: 'p',
      text: 'Iron at medium heat, the two-dot setting on most irons. Cotton and linen iron most easily while slightly damp, so iron a shirt before it has quite dried, or mist it with water first. Linen in particular comes out smoother damp.',
    },
    { type: 'product', slug: 'the-poplin-shirt' },
    { type: 'p', text: 'Work in the same order every time and a shirt takes about five minutes:' },
    {
      type: 'list',
      ordered: true,
      items: [
        'The collar: the underside first, from the points to the centre, then the top.',
        'The cuffs: inside, then outside, opened flat.',
        'The sleeves: laid flat along the seam, one side and then the other.',
        'The yoke: across the shoulders, over the narrow end of the board.',
        'The back, then the two fronts, working around the buttons rather than over them.',
      ],
    },
    {
      type: 'p',
      text: 'Hang it up straight away and let it cool before you wear it or put it away, because warm cotton creases again easily.',
    },

    { type: 'h2', text: 'Storing', id: 'storing' },
    {
      type: 'p',
      text: 'Hang shirts on hangers with shaped shoulders, buttoned at the top, with a little space between them so that they can air. A crowded rail creases shirts faster than wearing them does. For travel, roll a shirt or fold it around a sheet of paper, and hang it up when you arrive.',
    },
    {
      type: 'p',
      text: 'In the monsoon, damp is the problem. Put shirts away only when they are completely dry, open the cupboard on dry days to let the air through, and keep a sachet of silica gel inside. A shirt that smells musty needs washing and drying again.',
    },

    { type: 'h2', text: 'Everyday stains', id: 'stains' },
    {
      type: 'p',
      text: 'Deal with a stain as soon as you can, and use cold water, because hot water sets most stains. Dab rather than rub, and work from the back of the cloth so the mark is pushed out rather than in. Then wash the shirt as usual.',
    },
    {
      type: 'list',
      items: [
        'Food and oil: work a drop of dishwashing liquid into the mark, leave it for ten minutes, then rinse in cold water and wash.',
        'Turmeric and curry: rinse from the back under cold water straight away, then work in liquid detergent and wash. Hot water fixes the yellow.',
        'Tea and coffee: rinse in cold water, then soak in cool water with a little detergent for half an hour before washing.',
        'Sweat at the collar and underarms: rub in liquid detergent before every wash. Marks that have built up lift with a paste of baking soda and water, left for an hour and rinsed off.',
        'Ink: dab with a cotton pad dipped in rubbing alcohol, testing it first on the inside of the hem, then wash.',
      ],
    },
    {
      type: 'p',
      text: 'If a stain will not shift, wash the shirt again rather than reaching for bleach or a hot wash. Every shirt’s care label is on its product page too, under Fabric & care, with each symbol written out.',
    },
  ]

  const care: JournalStory = {
    slug: 'caring-for-cotton-and-linen',
    href: '/journal/caring-for-cotton-and-linen',
    title: 'Caring for cotton and linen',
    description:
      'Washing at 30 °C, drying in the shade, ironing a shirt in five minutes, storing shirts through the monsoon and lifting everyday stains.',
    standfirst: 'How to wash, dry, iron and store a cotton or linen shirt so that it keeps its size, its colour and its shape.',
    category: 'Care',
    side: 'both',
    readMinutes: readingMinutes(careBlocks),
    author: AUTHOR,
    date: '2026-10-09',
    hero: {
      src: '/images/editorial/linen-shirts-on-wooden-hangers.jpg',
      alt: 'Pale linen shirts on wooden hangers along a rail, shoulders and collars in a row',
      title: 'On shaped hangers.',
      caption: 'With a little space between them, so that they can air.',
    },
    blocks: careBlocks,
    productSlugs: ['the-poplin-shirt', 'the-linen-shirt', 'the-denim-shirt'],
    readNext: 'how-a-shirt-should-fit',
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Oxford, poplin or linen                                                                    */
  /* ---------------------------------------------------------------------------------------- */

  const clothBlocks: Block[] = [
    {
      type: 'p',
      text: 'Every shirt we sell is made from one of five cloths, and three of them do most of the work: Oxford cotton, cotton poplin and cotton-linen. They differ less in what they are made of than in how they are woven, and the weave decides how a shirt feels, how warm it is, how much it creases and how it ages. Here is how to tell them apart, and which to choose.',
    },
    {
      type: 'gallery',
      images: [
        {
          src: '/images/fabrics/oxford-cotton.jpg',
          alt: 'Pale blue Oxford cotton, close up, its paired white yarns showing in the weave',
          title: 'Oxford cotton.',
          caption: 'Fine yarns woven in pairs, for a soft, textured face.',
        },
        {
          src: '/images/fabrics/cotton-poplin.jpg',
          alt: 'Cotton poplin, close up, a fine and even plain weave',
          title: 'Cotton poplin.',
          caption: 'A close plain weave, smooth and cool.',
        },
        {
          src: '/images/fabrics/cotton-linen.jpg',
          alt: 'Sand-coloured cotton-linen, close up, an open plain weave with uneven threads',
          title: 'Cotton-linen.',
          caption: 'Linen and cotton woven together.',
        },
      ],
    },

    { type: 'h2', text: 'Oxford cotton', id: 'oxford' },
    {
      type: 'p',
      text: 'Oxford is woven with its fine yarns in pairs, each pair crossing a heavier yarn, which gives the cloth its soft, slightly textured face. Ours weighs 140 g per square metre: thick enough to wear without a vest underneath, and not heavy.',
    },
    {
      type: 'p',
      text: 'It feels soft from the first wear and softer with every wash. It creases less than poplin or linen, and gently, so it still looks right after a day at a desk or a long journey. It is warm enough for an air-conditioned office or a winter evening in the north, and comfortable on most days everywhere else.',
    },
    {
      type: 'p',
      text: 'Wear it every day: to work without a tie, at the weekend, for travel. [The Oxford Shirt](/products/the-oxford-shirt) has the button-down collar Oxford is known for, and [the Striped Oxford](/products/the-striped-oxford) has a fine stripe woven into the cloth. Wash it at 30 °C with similar colours and dry it on a hanger in the shade; it then needs only a light iron.',
    },

    { type: 'h2', text: 'Cotton poplin', id: 'poplin' },
    {
      type: 'p',
      text: 'Poplin is a plain weave, each yarn passing over one and under the next, packed closely with fine two-ply cotton. The result is smooth and cool against the skin, with a quiet sheen. Ours weighs 110 g per square metre, the lightest of the three, and it drapes cleanly.',
    },
    {
      type: 'p',
      text: 'Poplin irons crisp and holds a sharp collar, which is why office shirts are made from it. The same smooth face shows creases more readily than Oxford, so it looks its best freshly ironed. Light and closely woven, it is cool in dry heat and comfortable under air conditioning, though in sticky, humid weather cotton-linen breathes better.',
    },
    {
      type: 'p',
      text: 'Wear it to the office and for occasions, with a tie or open at the neck: [the Poplin Shirt](/products/the-poplin-shirt) and [the Pinstripe Shirt](/products/the-pinstripe-shirt). Its lightness also suits a loose shirt for hot days, which is why [the Cuban Collar Shirt](/products/the-cuban-collar-shirt) is made from it. Wash it at 30 °C and iron it at medium heat while it is still slightly damp.',
    },

    { type: 'h2', text: 'Cotton-linen', id: 'cotton-linen' },
    {
      type: 'p',
      text: 'Our linen shirts are woven from linen and cotton together, 55 parts linen to 45 of cotton. Linen fibres are long and stiff, so the cloth lets air through and dries quickly; the cotton softens it, and it creases a little less than pure linen. At 150 g per square metre it weighs slightly more than our Oxford, yet it is the coolest of the three to wear.',
    },
    {
      type: 'p',
      text: 'It starts slightly crisp and softens with every wash. It creases, and the creases are part of how it looks: a linen shirt worn all day should look as if it has been. For a neater shirt, hang it up the moment it comes out of the machine, and most creases fall out as it dries.',
    },
    {
      type: 'p',
      text: 'Wear it when it is hot and humid: an afternoon in Chennai in May, a wedding lunch outdoors, a week by the sea. [The Linen Shirt](/products/the-linen-shirt) has a spread collar and a chest pocket; [the Band-Collar Linen Shirt](/products/the-band-collar-linen) leaves the neck open, with a short band where the collar would be. Wash it at 30 °C, dry it in the shade to keep the colour, and iron it damp for a crisper look.',
    },

    { type: 'h2', text: 'Denim and chambray', id: 'denim-and-chambray' },
    {
      type: 'p',
      text: 'Two more cotton cloths complete the range. [Denim](/fabrics/denim) is a twill with an indigo warp across a white weft, so it is paler on the inside and fades where it is worn, at the collar, the cuffs and the seams. [Chambray](/fabrics/chambray) looks much the same, but it is a plain weave: lighter, softer and cooler than denim, and it fades more gently.',
    },

    { type: 'h2', text: 'Which to choose', id: 'choosing' },
    {
      type: 'list',
      items: [
        'For every day and for travel: Oxford cotton.',
        'For the office, a tie or an occasion: cotton poplin.',
        'For heat and humidity: cotton-linen.',
        'For the weekend: denim or chambray, or a Cuban collar in poplin.',
      ],
    },
    {
      type: 'p',
      text: 'Each cloth has a page of its own under [Fabrics](/fabrics), with its weight, where it is woven and every shirt we make from it.',
    },
  ]

  const cloth: JournalStory = {
    slug: 'oxford-poplin-or-linen',
    href: '/journal/oxford-poplin-or-linen',
    title: 'Oxford, poplin or linen',
    description:
      'How our shirting cloths differ in weave, weight, feel, warmth and creasing, how to look after each, and when to wear which.',
    standfirst: 'Three ways of weaving cotton and linen: what each feels like, how it behaves in the heat and how to look after it.',
    category: 'Fabric',
    side: 'both',
    readMinutes: readingMinutes(clothBlocks),
    author: AUTHOR,
    date: '2026-09-18',
    hero: {
      src: '/images/editorial/shirting-button-and-buttonhole.jpg',
      alt: 'Grey striped shirting with a pale blue placket, close up, with a four-hole button and a buttonhole',
      title: 'Up close.',
      caption: 'A fine grey stripe, with a plain pale blue on the placket.',
    },
    blocks: clothBlocks,
    productSlugs: ['the-oxford-shirt', 'the-poplin-shirt', 'the-linen-shirt'],
    readNext: 'caring-for-cotton-and-linen',
  }

  return [fit, care, cloth].sort((a, b) => b.date.localeCompare(a.date))
}

/** Newest first. */
export const journalStories: JournalStory[] = buildJournalStories()

export function getStory(slug: string): JournalStory | undefined {
  return journalStories.find((s) => s.slug === slug)
}
