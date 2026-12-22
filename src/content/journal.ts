/**
 * Journal stories, served at /journal/[slug]: three shirt guides (STITCHFORD.md §8), on how a shirt
 * should fit, on choosing between Oxford, poplin and linen, and on caring for cotton and linen.
 * They give practical advice in the shop's professional voice (design/brand/voice.md), without
 * anecdotes or literary asides, and a caption is a label of what the picture shows. Prices appear only
 * in the product cards the renderer adds for `product` blocks and "Shop the story", so the guides stay
 * true when a price changes. Reading times are worked out from the text.
 *
 * What the guides say about the fabrics and the cut is the catalogue's (src/server/data/catalogue.ts:
 * the weaves, weights and blends, the fit lines and the ease of each fit), and what they say about
 * washing and ironing follows the care label every shirt carries, so no advice here contradicts a
 * care symbol. Each opens with an editorial photograph of shirts or shirt fabric (STITCHFORD.md §4.5,
 * scripts/images/grade.mjs), whose caption ends with the photographer's name; inside are the
 * technical drawing and the fabrics' swatches, whose captions say they are illustrations.
 */

import { startingFacts, type FactValues } from '@/lib/site/facts'
import { readingMinutes } from './text'
import type { Block, JournalStory } from './types'

/** The author the starting guides are signed by: a stand-in (DESIGN.md §16). */
export const STARTING_AUTHOR = 'Meera Iyer'

/** The journal page's title, description and introduction, with each fact's value from `f`. */
export function journalIndexWith(f: FactValues) {
  return {
    title: 'Journal',
    description: `Style and care guides from ${f.name}: how a shirt should fit, how to choose between Oxford, poplin and linen, and how to care for cotton and linen.`,
    intro: 'Practical advice on choosing the right fit and fabric, and caring for your clothes.',
    shown: true,
    kinds: ['Fit', 'Fabric', 'Care'],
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
      text: 'A shirt that fits well looks neat and feels comfortable. When you try one on, check five areas: the shoulders, the chest, the sleeves, the collar and the length. Begin with the shoulders: a seam in the wrong place is difficult to correct, while a slightly long sleeve can be rolled up.',
    },

    { type: 'h2', text: 'Shoulders', id: 'shoulder' },
    {
      type: 'p',
      text: 'In a regular fit, the seam that joins the sleeve to the body should sit at the edge of your shoulder, where the arm begins. If the seam falls onto your upper arm, the shirt is too large. If it sits closer to your neck and pulls when you reach forward, the shirt is too small.',
    },
    {
      type: 'p',
      text: 'Our Cuban collar shirts have a relaxed, boxy fit with a dropped shoulder, so the seam sits slightly below the edge of your shoulder and the sleeves are looser.',
    },
    {
      type: 'quote',
      text: 'Check the shoulder seam first. If it sits at the edge of your shoulder, the rest of the shirt is likely to fit well.',
    },

    { type: 'h2', text: 'Chest', id: 'chest' },
    {
      type: 'p',
      text: 'Fasten the buttons and stand naturally. The front should lie flat, with no gaps between the buttons and no creases spreading from them. Then reach forward, as if holding a steering wheel. The back should move with you, without pulling across the shoulder blades.',
    },
    { type: 'product', slug: 'the-oxford-shirt' },
    {
      type: 'p',
      text: 'A shirt needs room for movement. In your size, our regular-fit shirts are 5 to 9 cm bigger around the chest than your body measurement, for a comfortable fit that tucks in neatly. Our Cuban collar shirts are 9 to 13 cm bigger, for a relaxed, boxy fit.',
    },

    { type: 'h2', text: 'Sleeves', id: 'sleeve' },
    {
      type: 'p',
      text: 'With your arms by your sides, a full sleeve should end where your wrist meets your hand, with the cuff just covering the wrist bone. When you bend your arm, the cuff should move back only slightly. A buttoned cuff should stay at your wrist and not slide down over your hand.',
    },
    {
      type: 'p',
      text: 'Half sleeves should end around the middle of your upper arm. On our Cuban collar shirts, they measure about 23 to 25 cm from the shoulder seam, depending on the size.',
    },

    { type: 'h2', text: 'Collar', id: 'collar' },
    {
      type: 'p',
      text: 'Our shirts are sized by chest measurement, so check the collar separately when your shirt arrives. Fasten the top button. You should be able to slide two fingers between the collar and your neck. If there is room for only one, the collar will feel tight with a tie. If there is room for three or more, it will be too loose to sit neatly under a tie. If you prefer to wear the collar open, a little extra room is not a concern.',
    },
    {
      type: 'p',
      text: 'The style of collar also affects how it sits. A button-down collar rolls softly over its buttons and can be worn with or without a tie. A spread collar lies flatter and is well suited to a tie. A Cuban collar lies open and has no top button, while a band collar is a short band around the neck, without collar points.',
    },

    { type: 'h2', text: 'Length', id: 'length' },
    {
      type: 'p',
      text: 'Shirts with a curved hem, such as our Oxford, formal and linen shirts, are long enough to stay tucked in when you sit down or reach up. To check, tuck in the shirt and raise your arms above your head. It should stay in place. If you wear the shirt untucked, the hem should end around the middle of your trouser fly. If it covers your seat, the shirt is better worn tucked in.',
    },
    {
      type: 'p',
      text: 'Our Cuban collar shirts have a straight hem and are a few centimetres shorter, because they are designed to be worn untucked.',
    },

    { type: 'h2', text: 'Measuring yourself', id: 'measuring' },
    {
      type: 'p',
      text: 'You will need a soft tape measure and, if possible, someone to help you. Wear a vest or a thin T-shirt, stand naturally and breathe normally.',
    },
    {
      type: 'p',
      text: 'Measure around the fullest part of your chest, under your arms and across your shoulder blades. Keep the tape level, and close to your body but not tight. Then find this measurement in the “Fits chest” column of our [size guide](/help/size-guide). The Indian size is the chest measurement in inches, so a 40-inch chest is size M (40) and a 42-inch chest is size L (42).',
    },
    {
      type: 'p',
      text: 'If you are between sizes, choose the larger size in a regular fit. In our relaxed Cuban collar shirts, we recommend your usual size, or one size down for a closer fit.',
    },

    { type: 'h2', text: 'Measuring a shirt you own', id: 'shirt-you-own' },
    {
      type: 'image',
      layout: 'aside',
      src: '/images/products/the-oxford-shirt/flat.svg',
      alt: 'Technical drawing of the Oxford Shirt from the front, marked A for chest, B for length, C for sleeve and D for shoulder',
      title: 'Where to measure.',
      caption: 'Chest (A), length (B), sleeve (C) and shoulder (D).',
    },
    {
      type: 'p',
      text: 'The most reliable guide to your size is a shirt that already fits you well. Button it, lay it flat on a table and smooth it out. Then take these four measurements, which are listed on the product page of every shirt:',
    },
    {
      type: 'list',
      items: [
        'Chest (A): straight across the front, from one armpit seam to the other. Double this figure for the full chest measurement.',
        'Length (B): from the seam under the collar, at the centre of the back, down to the hem.',
        'Sleeve (C): from the shoulder seam to the end of the cuff, or to the hem of a half sleeve.',
        'Shoulder (D): across the back, from one shoulder seam to the other.',
      ],
    },
    {
      type: 'p',
      text: 'Compare your measurements with those on the product page. If they are within 2 cm, the size is a good match. If the chest or shoulder differs by more than this, the shirt will fit differently from the one you own.',
    },

    { type: 'h2', text: 'Size exchanges', id: 'exchanges', offered: 'exchanges' },
    {
      type: 'p',
      text: 'If your shirt does not fit, you can exchange it for another size free of charge, with doorstep pickup. See [Returns & exchanges](/help/returns) for details.',
      offered: 'exchanges',
    },
  ]

  const fit: JournalStory = {
    slug: 'how-a-shirt-should-fit',
    href: '/journal/how-a-shirt-should-fit',
    title: 'How a shirt should fit',
    description:
      'How to check the fit of a shirt at the shoulders, chest, sleeves, collar and length, and how to measure yourself to find the right size.',
    standfirst: 'The five areas to check when you try on a shirt, and how to measure yourself to find the right size.',
    category: 'Fit',
    side: 'men',
    readMinutes: readingMinutes(fitBlocks),
    author: STARTING_AUTHOR,
    date: '2026-10-16',
    hero: {
      src: '/images/editorial/fastening-a-shirt-cuff.jpg',
      alt: 'A man in a white shirt fastening a turned-back double cuff, seen from the collar down',
      caption: 'A man fastening the cuff of a white shirt.',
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
      text: 'Cotton and linen shirts are easy to care for at home. The care label on each of our shirts gives six instructions: machine wash at 30\u00a0°C, do not bleach, do not tumble dry, line dry in shade, iron at medium heat and do not dry clean. This guide explains how to follow them, with advice on storage and stain removal.',
    },

    { type: 'h2', text: 'Washing', id: 'washing' },
    {
      type: 'p',
      text: 'Wash your shirts at 30\u00a0°C. A good detergent works well at this temperature, while hotter water can shrink cotton and linen and fade their colours. Choose a cotton programme with a gentle spin, and leave about a third of the drum empty so that the shirts can move freely and crease less.',
    },
    {
      type: 'p',
      text: 'Before washing, undo all the buttons, including those on the cuffs and the collar, so that the buttonholes do not stretch. Wash white and dark shirts separately, and turn dark shirts inside out. Indigo dye may run at first, so wash [the Denim Shirt](/products/the-denim-shirt) separately for the first few washes, and always inside out.',
    },
    {
      type: 'p',
      text: 'The collar and cuffs need the most attention. Before each wash, apply a little liquid detergent to the inside of the collar and along the edges of the cuffs. This helps to remove marks without scrubbing.',
    },
    {
      type: 'p',
      text: 'Do not use bleach, even on white shirts, because it weakens cotton and linen fibres. To keep white shirts bright, wash them soon after wearing, at 30\u00a0°C and with other whites.',
    },

    { type: 'h2', text: 'Drying', id: 'drying' },
    {
      type: 'p',
      text: 'Take shirts out of the machine as soon as the cycle ends. Shake each shirt firmly and place it on a hanger, with the top and middle buttons fastened and the collar and seams pulled straight. Most creases will fall out as the shirt dries, especially in linen.',
    },
    {
      type: 'p',
      text: 'Dry shirts in the shade, because strong sunlight fades colours, particularly dark shades and indigo. A shirt will usually dry within a few hours on an airy balcony or under a fan. During the monsoon, dry shirts indoors under a fan, and make sure they are completely dry before you put them away.',
    },
    {
      type: 'p',
      text: 'Do not tumble dry. The heat can shrink cotton and linen shirts, and sets creases that are difficult to iron out.',
    },

    { type: 'h2', text: 'Ironing', id: 'ironing' },
    {
      type: 'p',
      text: 'Iron at medium heat, which is the two-dot setting on most irons. Cotton and linen are easiest to iron while slightly damp, so iron your shirt before it dries completely, or spray it lightly with water first. This gives a smoother finish, particularly on linen.',
    },
    { type: 'product', slug: 'the-poplin-shirt' },
    { type: 'p', text: 'Follow the same order each time, and a shirt will take about five minutes to iron:' },
    {
      type: 'list',
      ordered: true,
      items: [
        'Collar: iron the underside first, from the points to the centre, then the top.',
        'Cuffs: open them flat, and iron the inside, then the outside.',
        'Sleeves: lay each sleeve flat along its seam, and iron one side, then the other.',
        'Shoulders: place the shoulder panel, or yoke, over the narrow end of the ironing board.',
        'Body: iron the back, then the two fronts, working around the buttons.',
      ],
    },
    {
      type: 'p',
      text: 'Hang the shirt up immediately, and let it cool before you wear it or put it away, because warm fabric creases easily.',
    },

    { type: 'h2', text: 'Storage', id: 'storing' },
    {
      type: 'p',
      text: 'Keep shirts on shaped hangers with the top button fastened, and leave a little space between them so that air can circulate. Shirts crease quickly on a crowded rail. When you travel, roll your shirts or fold them around a sheet of paper, and hang them up when you arrive.',
    },
    {
      type: 'p',
      text: 'During the monsoon, protect your shirts from damp. Put them away only when they are completely dry, open the wardrobe on dry days to let in fresh air, and keep a sachet of silica gel inside. If a shirt smells musty, wash and dry it again.',
    },

    { type: 'h2', text: 'Stain removal', id: 'stains' },
    {
      type: 'p',
      text: 'Treat stains as soon as possible, and use cold water, because hot water sets most stains. Dab the stain instead of rubbing it, and work from the back of the fabric so that the mark is pushed out. Then wash the shirt as usual.',
    },
    {
      type: 'list',
      items: [
        'Food and oil: work a drop of dishwashing liquid into the stain, leave it for ten minutes, then rinse in cold water and wash.',
        'Turmeric and curry: rinse immediately under cold water, from the back of the fabric, then apply liquid detergent and wash. Avoid hot water, which sets the yellow colour.',
        'Tea and coffee: rinse in cold water, then soak for half an hour in cool water with a little detergent before washing.',
        'Sweat: apply liquid detergent to the collar and underarms before each wash. For older marks, apply a paste of baking soda and water, leave it for an hour, then rinse and wash.',
        'Ink: test a little rubbing alcohol on the inside of the hem first. Then dab the stain with a cotton pad dipped in the alcohol, and wash.',
      ],
    },
    {
      type: 'p',
      text: 'If a stain remains, wash the shirt again at 30\u00a0°C, and avoid bleach and hot water. The care instructions for every shirt are also listed on its product page, under Fabric & care.',
    },
  ]

  const care: JournalStory = {
    slug: 'caring-for-cotton-and-linen',
    href: '/journal/caring-for-cotton-and-linen',
    title: 'Caring for cotton and linen',
    description:
      'How to wash, dry, iron and store cotton and linen shirts, with advice on stain removal and on caring for your shirts during the monsoon.',
    standfirst: 'How to wash, dry, iron and store your shirts so that they keep their size, colour and shape.',
    category: 'Care',
    side: 'both',
    readMinutes: readingMinutes(careBlocks),
    author: STARTING_AUTHOR,
    date: '2026-10-09',
    hero: {
      src: '/images/editorial/linen-shirts-on-wooden-hangers.jpg',
      alt: 'Pale linen shirts on wooden hangers along a rail, shoulders and collars in a row',
      caption: 'Linen shirts on shaped wooden hangers.',
    },
    blocks: careBlocks,
    productSlugs: ['the-poplin-shirt', 'the-linen-shirt', 'the-denim-shirt'],
    readNext: 'how-a-shirt-should-fit',
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Oxford, poplin or linen                                                                    */
  /* ---------------------------------------------------------------------------------------- */

  const fabricBlocks: Block[] = [
    {
      type: 'p',
      text: 'The fabric of a shirt affects how it feels, how cool it is to wear and how much ironing it needs. Most of our shirts are made in one of three fabrics: Oxford cotton, cotton poplin or cotton-linen. This guide explains how they compare and when to choose each one, and also covers denim and chambray.',
    },
    {
      type: 'gallery',
      images: [
        {
          src: '/images/fabrics/oxford-cotton.jpg',
          alt: 'Pale blue Oxford cotton, close up, with pairs of white yarns visible in the weave',
          title: 'Oxford cotton.',
          caption: 'Soft, with a lightly textured surface.',
        },
        {
          src: '/images/fabrics/cotton-poplin.jpg',
          alt: 'Cotton poplin, close up, with a fine, even weave',
          title: 'Cotton poplin.',
          caption: 'Smooth and crisp, with a subtle sheen.',
        },
        {
          src: '/images/fabrics/cotton-linen.jpg',
          alt: 'Sand-coloured cotton-linen, close up, with an open weave and slightly uneven yarns',
          title: 'Cotton-linen.',
          caption: 'Light and breathable, with a natural texture.',
        },
      ],
    },

    { type: 'h2', text: 'Oxford cotton', id: 'oxford' },
    {
      type: 'p',
      text: 'Oxford cotton is a soft, breathable fabric with a lightly textured surface, made by weaving pairs of fine yarns across a heavier one. At 140 g per square metre, it has more body than poplin without feeling heavy.',
    },
    {
      type: 'p',
      text: 'It feels soft from the first wear and becomes softer with every wash. It also creases less than poplin or linen, so it stays neat through a working day or a long journey. Oxford cotton is comfortable for most of the year, and warm enough for air-conditioned offices and cooler evenings.',
    },
    {
      type: 'p',
      text: 'Choose Oxford cotton for everyday wear, smart-casual offices and travel. [The Oxford Shirt](/products/the-oxford-shirt) has a classic button-down collar and a chest pocket, while [the Striped Oxford](/products/the-striped-oxford) has fine woven stripes and a clean, pocket-free front. Machine wash at 30\u00a0°C with similar colours and dry on a hanger in the shade, and the shirt will need only light ironing.',
    },

    { type: 'h2', text: 'Cotton poplin', id: 'poplin' },
    {
      type: 'p',
      text: 'Cotton poplin is a smooth, lightweight fabric, closely woven from fine yarns. It feels cool against the skin and has a subtle sheen. At 110 g per square metre, it is the lightest of the three and drapes well.',
    },
    {
      type: 'p',
      text: 'Poplin irons to a crisp finish and keeps the shape of a collar well, which makes it a popular choice for formal shirts. It shows creases more easily than Oxford cotton, so it looks best when freshly ironed. Poplin is comfortable in dry heat and in air-conditioned offices. On humid days, cotton-linen is more breathable.',
    },
    {
      type: 'p',
      text: 'Choose poplin for the office and special occasions, with a tie or open at the neck. [The Poplin Shirt](/products/the-poplin-shirt) and [the Pinstripe Shirt](/products/the-pinstripe-shirt) both have a spread collar and a curved hem designed to be worn tucked in. For warm weekends, [the Cuban Collar Shirt](/products/the-cuban-collar-shirt) offers the same lightweight fabric in a relaxed, half-sleeve style. Machine wash at 30\u00a0°C and iron at medium heat while slightly damp.',
    },

    { type: 'h2', text: 'Cotton-linen', id: 'cotton-linen' },
    {
      type: 'p',
      text: 'Our linen shirts are made in a blend of 55% linen and 45% cotton. Linen lets air pass through and dries quickly, while cotton makes the fabric softer and helps to reduce creasing. At 150 g per square metre, the blend is slightly heavier than our Oxford cotton, but it is the coolest of the three to wear.',
    },
    {
      type: 'p',
      text: 'Cotton-linen feels slightly crisp at first and softens with washing. Light creasing is a natural characteristic of the fabric and suits its relaxed style. For a neater finish, hang the shirt up straight after washing, and most creases will fall out as it dries.',
    },
    {
      type: 'p',
      text: 'Choose cotton-linen for hot and humid weather, holidays and outdoor occasions. [The Linen Shirt](/products/the-linen-shirt) has a spread collar and a chest pocket, while [the Band-Collar Linen Shirt](/products/the-band-collar-linen) has a neat band collar and an open neckline. Machine wash at 30\u00a0°C, dry in the shade to protect the colour, and iron while damp for a crisper finish.',
    },

    { type: 'h2', text: 'Denim and chambray', id: 'denim-and-chambray' },
    {
      type: 'p',
      text: 'For a casual look, we also offer shirts in denim and chambray. Our [denim](/fabrics/denim) is a lightweight cotton twill with a paler reverse. Its colour softens naturally with wear and washing, most noticeably at the collar, cuffs and seams. [Chambray](/fabrics/chambray) has the look of denim in a plain weave. It is lighter, softer and cooler to wear, and its colour fades more gently. Machine wash both at 30\u00a0°C. Always turn denim inside out, and wash it separately for the first few washes.',
    },

    { type: 'h2', text: 'Which fabric to choose', id: 'choosing' },
    {
      type: 'list',
      items: [
        'For everyday wear and travel: Oxford cotton, which is soft and creases the least of the three.',
        'For the office and special occasions: cotton poplin, which is smooth and irons to a crisp finish.',
        'For hot and humid weather: cotton-linen, which is the most breathable.',
        'For a casual weekend look: denim, chambray or a Cuban collar shirt in poplin.',
      ],
    },
    {
      type: 'p',
      text: 'Visit [Fabrics](/fabrics) to read about the weight, origin and care of each one, and to shop our shirts by fabric.',
    },
  ]

  const fabric: JournalStory = {
    slug: 'oxford-poplin-or-linen',
    href: '/journal/oxford-poplin-or-linen',
    title: 'Oxford, poplin or linen',
    description:
      'Compare Oxford cotton, cotton poplin and cotton-linen by weight, feel, comfort and care, and choose the right shirt fabric for every occasion.',
    standfirst: 'How our main shirt fabrics compare in feel, comfort and care, and which one to choose for work, weekends and warm weather.',
    category: 'Fabric',
    side: 'both',
    readMinutes: readingMinutes(fabricBlocks),
    author: STARTING_AUTHOR,
    date: '2026-09-18',
    hero: {
      src: '/images/editorial/shirting-button-and-buttonhole.jpg',
      alt: 'Grey striped shirt fabric with a pale blue placket, close up, with a four-hole button and a buttonhole',
      caption: 'Striped shirt fabric with a button and buttonhole.',
    },
    blocks: fabricBlocks,
    productSlugs: ['the-oxford-shirt', 'the-poplin-shirt', 'the-linen-shirt'],
    readNext: 'caring-for-cotton-and-linen',
  }

  return [fit, care, fabric].sort((a, b) => b.date.localeCompare(a.date))
}

/** Newest first. */
export const journalStories: JournalStory[] = buildJournalStories()

export function getStory(slug: string): JournalStory | undefined {
  return journalStories.find((s) => s.slug === slug)
}
