/**
 * Journal stories, served at /journal/[slug]. Text is set in the house serif, so it never
 * carries an amount in rupees: prices appear only in the product cards the renderer adds for
 * `product` blocks and "Shop the story". Reading times are worked out from the text.
 *
 * "Notes from the cutting table" adapts the approved Journal board. "How to pack for a winter
 * city break" is the lead story in the home page's journal band.
 */

import { startingFacts, type FactValues } from '@/lib/site/facts'
import { heightLabel } from '@/lib/sizes'
import { readingMinutes } from './text'
import type { Block, JournalStory } from './types'

const AUTHOR = 'Meera Iyer'
const COTTONBRO = 'cottonbro studio'

/** "The model is 6 ft 1 in (185 cm) and wears size 40." (heights from the catalogue) */
const modelLine = (cm: number, size: string) => `The model is ${heightLabel(cm)} and wears size ${size}.`

/** The journal page's title, description and introduction, with each fact's value from `f`. */
export function journalIndexWith(f: FactValues) {
  return {
    title: 'Journal',
    description: `Stories from ${f.name} about how our clothes are made, fitted, worn and looked after.`,
    intro: 'How our clothes are made, fitted, worn and looked after.',
  }
}

export const journalIndex = journalIndexWith(startingFacts)

/** The journal's stories, newest first, with each fact's value from `f` (src/lib/site/facts.ts). */
export function journalStoriesWith(f: FactValues): JournalStory[] {
const s = f

/* ------------------------------------------------------------------------------------------ */
/* Notes from the cutting table: making the Reading Coat                                        */
/* ------------------------------------------------------------------------------------------ */

const readingCoatBlocks: Block[] = [
  {
    type: 'p',
    text: 'The loden for the Reading Coat comes from a mill in Tyrol, where the cloth is woven loosely and then fulled: soaked, beaten and shrunk until the fibres lock together. What comes out weighs 540 grams a metre, dense enough to shed light rain and soft enough to drape. It also has a direction. Run your hand down it and it lies flat; run it up and it resists.',
  },
  { type: 'product', slug: 'the-reading-coat' },
  {
    type: 'p',
    text: 'Loden has been made in the Alps for centuries, first for shepherds and hunters who spent whole days outdoors. Fulling is what makes it work. The felted surface closes the gaps in the weave, so wind and light rain stay out while the wool still breathes, and it never turns clammy the way a coated fabric does. It is also why loden lasts: with the fibres locked together, it does not wear thin at the elbows or at the mouths of the pockets.',
  },
  {
    type: 'p',
    text: 'From Tyrol the rolls go to Guimarães, in the north of Portugal, to the family workshop that has cut and sewn our coats since 2014. Because the cloth has a direction, they still [cut one layer at a time](/journal/why-we-cut-one-layer-at-a-time). Stack it, and the pieces at the bottom shift: the nap on one sleeve ends up running against the other, and in daylight you see it as a faint difference in colour. So each coat is laid out alone on the long table, chalked by hand around the card pattern and cut with long shears rather than a machine knife.',
  },
  {
    type: 'p',
    text: 'Before any of that, each roll is unwound under daylight lamps and checked by eye for flaws: a thick thread, a thin patch, a mark from the mill. Anything that would fall on a front or a collar is marked in chalk and cut around, and a roll with more than a few flaws goes back to the mill. The pattern itself is card rather than paper, so its edges stay true after years of use, and every piece carries an arrow that is laid along the nap, pointing down the coat. Rain runs the way the nap does, off the cloth rather than into it.',
  },
  {
    type: 'gallery',
    images: [
      {
        src: '/images/editorial/atelier-cutting.jpg',
        alt: 'A hand cutting a length of grey wool with long black-handled shears on a wooden table',
        title: 'One layer at a time.',
        caption: 'The shears follow the chalk line drawn around the pattern.',
      },
      {
        src: '/images/editorial/atelier-tools.jpg',
        alt: 'Hands pinning a paper pattern to black cloth, beside gold shears, tape measures and a tray of pins',
        title: 'Before the chalk.',
        caption: 'The pattern is laid flat on the cloth and checked against the direction of the nap.',
      },
    ],
  },
  {
    type: 'p',
    text: 'The Reading Coat has a dropped shoulder: the sleeve seam sits a few centimetres below the point of the shoulder, so the sleeve hangs from the upper arm. The arm moves freely, the coat sits on broad and sloping shoulders alike, and with a jacket underneath nothing pulls across the back when you reach forward. A dropped shoulder is harder to set well than it looks, because the long, shallow curve of the sleeve head has to be eased in by hand, where any pucker shows. The collar is cut in two parts, the collar itself and a stand beneath it, so that it can be turned up against the wind and folded flat again without a crease.',
  },
  {
    type: 'p',
    text: 'In a size 40 the Reading Coat is 112 cm long, which brings it below the knee on most men: long enough to cover a jacket and keep the knees dry, short enough to sit in a car without folding the hem beneath you. It measures 60 cm across the chest, laid flat, which leaves room for tailoring underneath without looking oversized over a jumper.',
  },
  {
    type: 'p',
    text: 'The body of the coat is unlined. Only the sleeves and the yoke are lined, in cupro, so that the coat slides on easily over a jumper or a jacket. Cupro is spun from the fine fibres left on cotton seeds after ginning; it is as smooth as silk, breathes like cotton and does not cling to wool. Leaving the body unlined keeps the coat light, but it leaves every seam inside on show, and that is where the workshop spends most of its time.',
  },
  {
    type: 'quote',
    text: 'You can tell how well a coat is made by looking inside it. That is why we bind every seam.',
    cite: 'Rui Fernandes, head cutter at the workshop in Guimarães',
  },
  {
    type: 'image',
    layout: 'aside',
    src: '/images/editorial/reading-coat-newspaper.jpg',
    alt: 'A man in a loden overcoat reads a newspaper, seated against an amber wall among dried grasses',
    title: 'Why it is called the Reading Coat.',
    caption: 'It is cut with room across the back, so you can sit and read in it without the shoulders pulling.',
  },
  {
    type: 'p',
    text: 'Loden does not fray, which tempts makers to leave its edges raw. The workshop binds them instead. Every inside seam is wrapped in a narrow cotton tape, so the coat looks finished when it is worn open or thrown over a chair. It adds most of a day to each coat.',
  },
  {
    type: 'p',
    text: 'The hem is turned up and felled by hand. Each stitch catches only a few fibres of the outer cloth, so nothing shows on the outside, and the hem can be let down or taken up at a fitting years from now. The fly front hides the buttons behind a strip of loden, so nothing catches on a bag strap, and a long vent at the back opens when you walk or sit. The patch pockets, deep enough for a paperback, are held at each top corner with a small bar of stitches, where a hand pushed in every day would otherwise pull them away.',
  },
  {
    type: 'p',
    text: 'Loden cannot be pressed flat like a smooth worsted; a hot iron would crush the nap and leave a shine. The coat is shaped instead with steam held just above the cloth, and brushed while it is still warm so that the nap stands up again. It takes longer than pressing, and it is why a new coat looks soft rather than flat.',
  },
  {
    type: 'p',
    text: 'The last hour belongs to the buttons: horn, cut from one batch so the grain matches, and sewn on a thread shank tall enough to sit above two layers of cloth. Then the coat is steamed, hung for a night and checked against the pattern once more before it is packed and sent to Mumbai.',
  },
  {
    type: 'p',
    text: 'That last check is made by someone who did not sew the coat. They look along each sleeve in daylight to be sure the nap runs the same way as the front, measure the length and the sleeves against the size chart, check that the hem hangs level with the coat on a stand, and give every button a firm pull. A coat that fails goes back to the bench that made it.',
  },
  {
    type: 'p',
    text: 'Loden is made for cold, damp air rather than deep frost: a Delhi December, with fog in the morning and single figures at night, a week in the hills in January, or a winter abroad. We make the Reading Coat in chest sizes 36 to 46, cut with room for a jacket underneath, so most people take their usual chest size. If you are between two sizes, a client advisor can help you choose, and the sleeves can be adjusted at a fitting.',
  },
  {
    type: 'p',
    text: `Once the coat is yours, our atelier on Rampart Row in Kala Ghoda looks after it. Sleeve and hem alterations are complimentary within ${f.alterationDays} days, in person or after a video fitting from another city, and we repair the coat for as long as you wear it.`,
  },
  {
    type: 'p',
    text: 'Loden asks for little in return. Brush it after wearing, hang it on a broad hanger overnight before it goes back in the wardrobe, and have it dry cleaned once a season at most. A shower is no reason to clean it: let it dry at room temperature, away from direct heat, and brush it once it has. Through the monsoon, keep it in a cotton bag rather than plastic; [our guide to caring for wool](/journal/wool-that-lasts) covers the rest.',
  },
  {
    type: 'gallery',
    images: [
      {
        src: '/images/products/reading-coat/5-seated.jpg',
        alt: 'A man seated in the loden Reading Coat, one arm across his chest, the fabric falling in heavy folds',
        title: 'Worn in.',
        caption: 'Loden softens and takes the shape of the wearer over a season.',
      },
      {
        src: '/images/editorial/atelier-threading.jpg',
        alt: 'Hands threading a needle at a worktable, a tape measure around the neck and pins in a tweed pincushion',
        title: 'By hand.',
        caption: 'Each horn button is sewn on with a thread shank, so it sits clear of the cloth.',
      },
    ],
  },
]

const readingCoat: JournalStory = {
  slug: 'making-the-reading-coat',
  href: '/journal/making-the-reading-coat',
  title: 'Notes from the cutting table: making the Reading Coat',
  description:
    'How the Reading Coat is made in Guimarães, Portugal: Tyrolean loden cut one layer at a time, bound seams, hand-felled hems and shanked horn buttons.',
  standfirst: 'How the Reading Coat is made, from a roll of Tyrolean loden to a finished coat that keeps off the rain.',
  category: 'Making',
  side: 'men',
  readMinutes: readingMinutes(readingCoatBlocks),
  author: AUTHOR,
  photographer: COTTONBRO,
  date: '2026-10-16',
  hero: {
    src: '/images/editorial/reading-coat-wide.jpg',
    alt: 'A man in a long loden overcoat sits on a rock among dried grasses and branches, in front of a rust-coloured wall',
    title: 'The Reading Coat in loden wool.',
    caption: modelLine(185, '40'),
  },
  teaser: {
    src: '/images/editorial/reading-coat-newspaper.jpg',
    alt: 'A young man in a loden overcoat reads a newspaper against an amber wall',
  },
  theme: 'rust',
  blocks: readingCoatBlocks,
  productSlugs: ['the-reading-coat', 'the-moss-crew', 'the-driving-gloves'],
  readNext: 'wool-that-lasts',
}

/* ------------------------------------------------------------------------------------------ */
/* Why we still cut one layer at a time                                                         */
/* ------------------------------------------------------------------------------------------ */

const oneLayerBlocks: Block[] = [
  {
    type: 'p',
    text: 'In most clothing factories, cloth is spread on a long table in a stack dozens of layers deep, with a paper plan of every piece laid on top. A cutter guides an upright knife, or a computer guides a blade, through the whole stack at once. For plain cotton shirting it is fast and accurate, and there is nothing wrong with it.',
  },
  {
    type: 'p',
    text: 'Our coats are cut differently. At the workshop in Guimarães that makes them, each coat is laid out alone on the table, the card pattern is chalked around by hand, and the pieces are cut with long shears. It is slower, and it uses more cloth. There are three reasons we do it.',
    // With Men only, two of the three sections are hidden (spec/SIDES.md §12.4).
    oneSide: {
      men: 'Our coats are cut differently. At the workshop in Guimarães that makes them, each coat is laid out alone on the table, the card pattern is chalked around by hand, and the pieces are cut with long shears. It is slower, and it uses more cloth. The reason is in the cloth itself.',
    },
  },
  { type: 'h2', text: 'Cloth with a direction', id: 'nap' },
  {
    type: 'p',
    text: 'Loden and brushed wool have a nap: the surface fibres lie one way, like the pile of velvet. Seen along the nap the cloth looks lighter, and against it darker. Every piece of a coat has to be laid with the nap running the same way, down the body, or the two sleeves will look like two shades of one colour as soon as you stand in daylight.',
    oneSide: {
      women:
        'Brushed wool has a nap: the surface fibres lie one way, like the pile of velvet. Seen along the nap the cloth looks lighter, and against it darker. Every piece of a coat has to be laid with the nap running the same way, down the body, or the two sleeves will look like two shades of one colour as soon as you stand in daylight.',
    },
  },
  {
    type: 'p',
    text: 'In a deep stack, heavy cloth also shifts. A double-faced wool of 620 grams a metre, like the one in the [Ink Coat](/products/the-ink-coat), settles under its own weight, and a knife pushing through it drifts slightly from the line by the time it reaches the bottom layers. Cut alone, every piece is exactly the shape of the pattern and lies the way its arrow points.',
    oneSide: {
      men: 'In a deep stack, heavy cloth also shifts. A loden of 540 grams a metre, like the one in the [Reading Coat](/products/the-reading-coat), settles under its own weight, and a knife pushing through it drifts slightly from the line by the time it reaches the bottom layers. Cut alone, every piece is exactly the shape of the pattern and lies the way its arrow points.',
    },
  },
  {
    type: 'image',
    layout: 'wide',
    src: '/images/fabrics/double-faced-wool.jpg',
    alt: 'Close-up of charcoal wool twill, the diagonal lines of the weave running across the frame',
    title: 'Double-faced wool from Biella.',
    caption: 'Two cloths woven as one and brushed on both faces, 620 grams a metre.',
    shownWhen: ['both', 'women'],
  },
  { type: 'h2', text: 'Checks that meet', id: 'checks', shownWhen: ['both', 'women'] },
  {
    type: 'p',
    shownWhen: ['both', 'women'],
    text: 'The [Check Overcoat](/products/the-check-overcoat) is made in a small Shetland wool check. On a well-made coat, the check runs unbroken across the front edge, the side seams, the pockets and the back of the collar. That happens only if each piece is placed on the cloth by eye, so that a line of the check falls in the same place on every piece it has to meet. In a stack, no two layers lie exactly over each other, and the check wanders by a few millimetres from one coat to the next.',
  },
  {
    type: 'image',
    layout: 'aside',
    src: '/images/products/check-overcoat/2-front.jpg',
    alt: 'A woman in a brown and cream check overcoat, seen from the front, waist up, one hand at her waist',
    title: 'The Check Overcoat.',
    caption: modelLine(172, 'S'),
    shownWhen: ['both', 'women'],
  },
  { type: 'h2', text: 'Silk on the bias', id: 'bias', shownWhen: ['both', 'women'] },
  {
    type: 'p',
    shownWhen: ['both', 'women'],
    text: 'The [Bias Slip](/products/the-bias-slip) is cut on the bias, at forty-five degrees to the weave, which is what lets washed silk follow the body without clinging. Silk this fine slides at the touch of the shears, so it is laid on a sheet of paper and cut through the paper, one slip at a time. The seams are then sewn as French seams, with every raw edge enclosed, and the hem is rolled by hand.',
  },
  { type: 'h2', text: 'What it changes', id: 'difference' },
  {
    type: 'p',
    text: 'Cutting one layer at a time takes longer, and laying every piece with the nap running one way uses more cloth than turning pieces to fit together. In return, each length is looked at as it is laid out, and a flaw from the mill, a thick thread or a mark, can be cut around rather than discovered later in a finished coat.',
  },
  {
    type: 'p',
    text: 'Not everything is cut this way. Linings and pocket bags have no nap and no pattern to match, so they are cut in small stacks, because there is nothing to gain by doing otherwise.',
  },
  {
    type: 'p',
    text: 'You can check any coat in a minute, ours or anyone else’s. Stand by a window and compare the sleeves with the front: they should be the same shade. On a check, follow one line of it across the front edge and round the side seam. Then look inside. A coat that has been cut with care has usually been sewn with care too.',
    oneSide: {
      men: 'You can check any coat in a minute, ours or anyone else’s. Stand by a window and compare the sleeves with the front: they should be the same shade. Then look inside. A coat that has been cut with care has usually been sewn with care too.',
    },
  },
  {
    type: 'p',
    text: 'The season’s coats are at our atelier in Kala Ghoda, and our tailors are always happy to show you the inside of one.',
  },
]

const oneLayer: JournalStory = {
  slug: 'why-we-cut-one-layer-at-a-time',
  href: '/journal/why-we-cut-one-layer-at-a-time',
  title: 'Why we still cut one layer at a time',
  description:
    'Most clothes are cut by machine through a deep stack of cloth. Our coats are cut one at a time, by hand: the reasons, and what it changes in the coat you wear.',
  standfirst:
    'Most clothes are cut by machine through a stack of cloth dozens of layers deep. Our coats are cut one at a time, by hand. Here is why, and what it changes in the coat you wear.',
  category: 'Making',
  side: 'both',
  readMinutes: readingMinutes(oneLayerBlocks),
  author: AUTHOR,
  date: '2026-09-18',
  hero: {
    src: '/images/fabrics/loden.jpg',
    alt: 'Lengths of olive-green wool cloth, folded and stacked one on another',
    title: 'Loden, folded as it comes from the mill.',
    titleOneSide: { women: 'Wool cloth, folded as it comes from the mill.' },
    caption: 'Each length has a nap, and the nap decides how every piece is laid.',
  },
  theme: 'sage',
  blocks: oneLayerBlocks,
  productSlugs: ['the-check-overcoat', 'the-ink-coat', 'the-bias-slip'],
  readNext: 'making-the-reading-coat',
}

/* ------------------------------------------------------------------------------------------ */
/* Wool that lasts                                                                              */
/* ------------------------------------------------------------------------------------------ */

const woolBlocks: Block[] = [
  {
    type: 'p',
    text: 'Wear rarely ruins a good coat. Damp and moths do. In Mumbai, Kolkata or Kochi, the air from June to September stays humid enough for mould to grow on anything put away damp, and clothes moths feed on wool that has been stored unbrushed. Both are far easier to prevent than to repair, and a few habits are enough.',
  },
  { type: 'h2', text: 'After each wear', id: 'after-wear' },
  {
    type: 'p',
    text: 'Brush the coat with a natural-bristle clothes brush, from the collar down, in the direction of the nap. Spend longest on the collar, shoulders and cuffs, where dust, skin and crumbs collect: moth larvae go for soiled wool far more readily than clean. Then empty the pockets and leave the coat on a broad wooden hanger for a night, in the room rather than the wardrobe, so that the moisture it has picked up can dry out before it is shut away.',
  },
  {
    type: 'image',
    layout: 'aside',
    src: '/images/products/reading-coat/6-collar.jpg',
    alt: 'A man in the loden Reading Coat holding the front closed, the collar standing up behind his neck',
    title: 'Start at the collar.',
    caption: 'Dust and skin collect where the cloth meets the neck.',
  },
  {
    type: 'p',
    text: 'Fold knitwear rather than hanging it, which stretches the shoulders.',
  },
  { type: 'h2', text: 'If it is caught in the rain', id: 'rain' },
  {
    type: 'p',
    text: 'Shake it off and hang it on its hanger at room temperature, away from heaters, direct sun and hairdryers, which shrink and harden wool. Button it to hold the front in shape. Once it is completely dry, brush it to lift the nap. Loden and double-faced wool are made to shed light rain, so a shower is not a reason to send a coat to the dry cleaner.',
    oneSide: {
      women:
        'Shake it off and hang it on its hanger at room temperature, away from heaters, direct sun and hairdryers, which shrink and harden wool. Button it to hold the front in shape. Once it is completely dry, brush it to lift the nap. Double-faced wool is made to shed light rain, so a shower is not a reason to send a coat to the dry cleaner.',
      men: 'Shake it off and hang it on its hanger at room temperature, away from heaters, direct sun and hairdryers, which shrink and harden wool. Button it to hold the front in shape. Once it is completely dry, brush it to lift the nap. Loden is made to shed light rain, so a shower is not a reason to send a coat to the dry cleaner.',
    },
  },
  {
    type: 'p',
    text: 'A waxed cotton trench needs only a wipe with a damp sponge. Never wash it, and never iron the waxed side.',
    shownWhen: ['both', 'women'],
  },
  { type: 'h2', text: 'Before the monsoon', id: 'storing' },
  {
    type: 'p',
    text: 'Have the coat dry cleaned once, at the end of winter, so that it goes into storage clean. Once a season is enough; more often wears the cloth. Take it out of the dry cleaner’s polythene as soon as you are home. Plastic traps moisture, and damp wool in a sealed bag is where mould begins.',
  },
  {
    type: 'p',
    text: 'Store it in a breathable cotton garment bag on a broad hanger, with room around it. Lay knitwear in a drawer or a box lined with tissue. Keep leather gloves in a cotton pouch: leather left in plastic through the monsoon can grow mould within weeks.',
  },
  {
    type: 'p',
    text: 'If you can, keep the wardrobe away from an outside wall, and put a moisture absorber inside it, silica gel or a calcium chloride tub, changed when it is full. In a very damp flat, a dehumidifier running in the room for a few hours a day does more than anything placed in the cupboard.',
  },
  { type: 'h2', text: 'Keeping moths away', id: 'moths' },
  {
    type: 'p',
    text: 'Cedar blocks, lavender and dried neem leaves, which many Indian households already use, discourage moths, and cedar can be refreshed with a light sanding when its scent fades. None of them kills eggs or larvae. Camphor and naphthalene are stronger, but their smell stays in wool for weeks; if you use them, keep them in a pouch, away from the cloth.',
  },
  {
    type: 'p',
    text: 'What protects a coat most is being looked at. Once a month through the monsoon, on a dry day, take your wool out, shake it, and look at the underside of the collar, under the arms and behind the pocket flaps. Small irregular holes, fine silky threads or tiny grains like sand are signs of moths.',
  },
  {
    type: 'p',
    text: 'If you find them, seal the piece in a plastic bag and leave it in the freezer for a week, which kills eggs and larvae. Let it come back to room temperature inside the bag, so that no condensation forms on the wool, then brush it well and clean out the wardrobe before anything goes back in.',
  },
  {
    type: 'gallery',
    images: [
      {
        src: '/images/fabrics/lambswool.jpg',
        alt: 'Close-up of a grey-brown lambswool knit',
        title: 'Lambswool.',
        caption: 'Fold knitwear and store it in tissue, never on a hanger.',
        shownWhen: ['both', 'men'],
      },
      {
        src: '/images/products/driving-gloves/1-still-life.jpg',
        alt: 'A pair of chestnut calf-leather gloves with ribbed knit cuffs and press-stud tabs, on a pale grey ground',
        title: 'The Driving Gloves in chestnut calf leather.',
        caption: 'Wipe leather with a soft, dry cloth and keep it in cotton, not plastic.',
      },
    ],
  },
  { type: 'h2', text: 'If the damage is done', id: 'repairs' },
  {
    type: 'p',
    text: `Mould spots on wool can often be brushed away outdoors once the coat is dry and has been aired in the shade; bring it to us if a mark remains. Moth holes in a ${f.name} coat can be mended at the atelier by reweaving, and a lining spoiled by damp can be replaced, at the cost of the work. [Book a repair](/services/fittings#repairs) by phone or on WhatsApp.`,
  },
]

const wool: JournalStory = {
  slug: 'wool-that-lasts',
  href: '/journal/wool-that-lasts',
  title: 'Wool that lasts: brushing, airing and storing a coat through the monsoon',
  description:
    'How to keep a wool coat free of mould and moths in Indian humidity: brushing, airing, drying after rain, storing for the monsoon and dealing with moths.',
  standfirst:
    'A wool coat bought for a North Indian winter spends most of the year in a wardrobe, often through four months of monsoon. A few habits keep it free of mould and moths.',
  category: 'Care',
  side: 'both',
  readMinutes: readingMinutes(woolBlocks),
  author: AUTHOR,
  date: '2026-10-09',
  hero: {
    src: '/images/fabrics/wool-flannel.jpg',
    alt: 'Close-up of grey woven wool flannel, gathered in soft folds',
    title: 'Wool flannel, up close.',
    caption: 'Brushing with the nap lifts dust out of the weave before it settles.',
  },
  theme: 'slate',
  blocks: woolBlocks,
  productSlugs: ['the-reading-coat', 'the-ink-coat', 'the-moss-crew'],
  readNext: 'what-happens-at-a-fitting',
}

/* ------------------------------------------------------------------------------------------ */
/* What happens at a fitting                                                                    */
/* ------------------------------------------------------------------------------------------ */

const fittingBlocks: Block[] = [
  {
    type: 'p',
    text: `Most people who book a fitting with us have bought a coat and want the sleeves right. Some come before they buy, to choose between two sizes. Either way, a fitting takes ${s.fittingLength}, and sleeve and hem alterations on anything bought from us are complimentary within ${f.alterationDays} days of delivery.`,
  },
  { type: 'h2', text: 'What to bring', id: 'bring' },
  {
    type: 'p',
    text: 'Bring the piece, if you have it, and wear or bring what you mean to wear with it. A thick jumper changes where a coat sleeve falls, a heel changes where a hem should end, and a coat fitted over a shirt in October will feel tight over knitwear in December. If you are between sizes, tell us when you book and we will have both ready.',
    oneSide: {
      men: 'Bring the piece, if you have it, and wear or bring what you mean to wear with it. A thick jumper changes where a coat sleeve falls, a thicker sole changes where a hem should end, and a coat fitted over a shirt in October will feel tight over knitwear in December. If you are between sizes, tell us when you book and we will have both ready.',
    },
  },
  { type: 'h2', text: 'What the tailor looks at', id: 'fit' },
  {
    type: 'p',
    text: 'The tailor starts with the shoulders, because they are the one part of a coat that cannot really be changed. The seam should sit at the edge of your shoulder, and the cloth should fall straight from it, without a dent at the top of the sleeve. If the shoulders are wrong, we will say so, and suggest the other size rather than an alteration.',
  },
  {
    type: 'p',
    text: 'Then the sleeves. With your arms relaxed, a coat sleeve should cover the cuff of a shirt or jumper and end around the base of your thumb. The tailor asks you to reach forward, as if for a steering wheel or a bag, and checks that your wrist stays covered. Then the length: for a long coat, we look at it with you standing and sitting, in the shoes you will wear.',
  },
  {
    type: 'image',
    layout: 'aside',
    src: '/images/products/ink-coat/2-front.jpg',
    alt: 'A woman in a long black wool coat over a black roll-neck, seen from the front, waist up, holding the lapel',
    title: 'The Ink Coat, from the front.',
    caption: modelLine(177, 'S'),
  },
  {
    type: 'p',
    text: 'Everything is marked with pins and chalk on the coat itself. Before you leave, the tailor goes through what will change and by how much, and you agree the marks together.',
  },
  { type: 'h2', text: 'What can be changed', id: 'changes' },
  {
    type: 'list',
    items: [
      'Sleeves can be shortened, or lengthened by up to 2 cm where there is cloth turned in at the cuff.',
      'Hems can be taken up, or let down where the turn allows.',
      'A coat can be taken in at the waist or the back seam, and buttons can be moved.',
      'Shoulders, and the size of a coat overall, cannot be changed well. For those, we suggest another size.',
    ],
  },
  { type: 'h2', text: 'By video', id: 'video' },
  {
    type: 'p',
    text: 'If you are not in Mumbai, we do the same over a WhatsApp video call. You will need daylight, a phone propped at chest height and, ideally, someone to hold it while you turn. The tailor watches you move, then talks you through folding the sleeves and hem to the right length and pinning them with safety pins. A courier collects the coat from your door, we alter it to your pins, and send it back.',
  },
  { type: 'h2', text: 'Afterwards', id: 'afterwards' },
  {
    type: 'p',
    text: `Most alterations are ready within ${s.alterationTurnaround}. You can collect from the atelier, or we send the piece back by courier at no charge. An altered piece cannot be returned, so if you have any doubt about the size, exchange it first and alter it after.`,
  },
  {
    type: 'p',
    text: `To book, call ${f.phoneLink} or message us on [WhatsApp](${f.whatsappHref}), ${f.hours}. Our page on [fittings and repairs](/services/fittings) has the details.`,
  },
]

const fitting: JournalStory = {
  slug: 'what-happens-at-a-fitting',
  href: '/journal/what-happens-at-a-fitting',
  title: 'What happens at a fitting',
  description:
    'Half an hour with a tailor at our Mumbai atelier or by video: what to bring, what we check, and what can and cannot be changed.',
  standfirst:
    'Half an hour with a tailor, at the atelier in Kala Ghoda or by video. What to bring, what we look at, and what can and cannot be changed.',
  category: 'Fittings',
  side: 'both',
  readMinutes: readingMinutes(fittingBlocks),
  author: AUTHOR,
  photographer: COTTONBRO,
  date: '2026-10-02',
  hero: {
    src: '/images/editorial/atelier-threading.jpg',
    alt: 'A tailor threading a needle at a worktable, a tape measure around the neck and pins in a tweed pincushion',
    title: 'At the worktable.',
    caption: 'Pins, chalk, thread and a tape measure are most of what a fitting needs.',
  },
  teaser: {
    src: '/images/editorial/atelier-tools.jpg',
    alt: 'Hands pinning a paper pattern beside gold shears and tape measures on black fabric',
  },
  blocks: fittingBlocks,
  productSlugs: ['the-ink-coat', 'the-reading-coat', 'the-check-overcoat'],
  readNext: 'why-we-cut-one-layer-at-a-time',
}

/* ------------------------------------------------------------------------------------------ */
/* How to pack for a winter city break                                                          */
/* ------------------------------------------------------------------------------------------ */

const travelBlocks: Block[] = [
  {
    type: 'p',
    text: 'From Mumbai or Chennai, a winter city break means packing for weather you rarely dress for at home: single figures by day, rain on many of them, and long walks between a cold street and an overheated museum. It is easier with fewer clothes, chosen to layer, than with a suitcase of jumpers, and all of it will fit in one cabin bag with the coat on your back.',
  },
  { type: 'h2', text: 'Start with the weather', id: 'weather' },
  {
    type: 'p',
    text: 'London and Paris in December have daytime highs of about 8 degrees, and it rains on roughly one day in three. Berlin, Vienna and Prague are colder, with highs of three or four degrees and frost on many nights. Look at the forecast a week before you leave, and pack for the coldest evening rather than the average afternoon: on holiday you spend far more of the day outdoors than you do at home.',
  },
  { type: 'h2', text: 'Wear the coat', id: 'coat' },
  {
    type: 'p',
    text: 'The coat is the bulkiest thing you will take, so wear it on the plane, and choose it first: everything else is planned around it. A long coat in double-faced wool, like the [Ink Coat](/products/the-ink-coat), is warm enough for London or Paris in December over a fine knit, and because it has no lining at the front, it folds flat on your lap or in an overhead locker without a lining twisting inside it.',
  },
  {
    type: 'p',
    text: 'For a milder city, or one where rain matters more than cold, a trench does more. The [Field Trench](/products/the-field-trench) is waxed cotton and sheds a downpour; on colder days, wear a knit underneath it. For Rome or Lisbon, where December is cool rather than cold, the [Ecru Trench](/products/the-ecru-trench) in undyed cotton gabardine is lighter again.',
  },
  {
    type: 'image',
    layout: 'wide',
    src: '/images/editorial/field-trench-landscape.jpg',
    alt: 'A woman in an olive belted trench coat stands among bare branches and daffodils against a pale grey wall',
    title: 'The Field Trench in waxed cotton.',
    caption: modelLine(172, 'S'),
  },
  { type: 'h2', text: 'Knits for layering', id: 'knits' },
  {
    type: 'p',
    text: 'Two or three fine knits do more than one heavy one. [The Roll-neck](/products/the-roll-neck), in extra-fine merino, sits flat under a coat, keeps your neck warm on milder days without a scarf, and can be worn two days running, because merino resists odour and recovers its shape overnight, folded over a chair. Roll knits rather than folding them: they take less room and arrive without creases. Keep them fine enough to wear under the coat without bunching at the armholes; a chunky jumper under a fitted coat pulls across the back and makes the sleeves look short.',
  },
  { type: 'h2', text: 'Keep to three colours', id: 'colours' },
  {
    type: 'p',
    text: 'A small bag works when everything goes with everything else. Choose one dark colour for the coat and trousers, such as ink, loden or charcoal; one light colour for knits and shirts; and one colour you love, for a scarf or the dress. Then any top goes with any pair of trousers, and a week of outfits comes from far fewer clothes.',
  },
  { type: 'h2', text: 'One thing for the evening', id: 'evening' },
  {
    type: 'p',
    text: 'A slip dress weighs almost nothing and takes the least room of anything in the bag. The [Bias Slip](/products/the-bias-slip), in washed silk, goes under the coat for dinner, over a roll-neck or with tights and boots, and on its own in a warm restaurant. Fold it in tissue, and hang it in the bathroom while you shower on the first evening: the steam lets the creases fall out.',
  },
  {
    type: 'image',
    layout: 'aside',
    src: '/images/editorial/layered-for-evening.jpg',
    alt: 'A woman in a sage silk slip dress, a beige trench coat slipping from her shoulders, among budding branches',
    title: 'The Bias Slip in washed silk.',
    caption: `Under a trench for the evening. ${modelLine(172, 'S')}`,
  },
  { type: 'h2', text: 'Hands and feet', id: 'accessories' },
  {
    type: 'p',
    text: 'Gloves are the thing most often forgotten and most often needed. Keep a pair in the coat pocket from the moment you leave home. Unlined leather, like our [Driving Gloves](/products/the-driving-gloves), is fine enough to hold a ticket, a map or a cup of coffee without taking them off. It is not made for hard frost, so in a colder city keep your hands in your pockets between stops. A wool scarf is the lightest warmth you can carry: wrapped twice, it closes the neck of the coat, and on the plane it doubles as a pillow.',
  },
  {
    type: 'p',
    text: 'Take one pair of waterproof boots and wear them on the plane with the coat; city streets in winter are wet more often than they are cold. A pair of trousers in dark wool will go with everything you wear above them.',
  },
  { type: 'h2', text: 'A week in one cabin bag', id: 'list' },
  {
    type: 'list',
    items: [
      'Worn on the plane: the coat, a fine knit, dark wool trousers and waterproof boots, with gloves in a pocket.',
      'Two more fine knits, one of them a roll-neck.',
      'A second pair of trousers, or a skirt.',
      'Two shirts or blouses to wear under the knits.',
      'The slip dress, folded in tissue.',
      'A pair of flat shoes for the evening.',
      'A wool scarf, socks and tights for the week, and a cotton bag for laundry.',
    ],
  },
  { type: 'h2', text: 'In the bag', id: 'packing' },
  {
    type: 'p',
    text: 'Order matters in a cabin bag. Shoes go at the bottom, against the wheels; rolled knits along the sides; the slip in its tissue on top. Keep the cotton bag for anything worn, so it does not sit against clean clothes, and leave a little room for what you bring back.',
  },
  {
    type: 'p',
    text: 'On a long flight the coat doubles as a blanket. Before it goes in the overhead locker, fold it in half lengthways with the outside turned in, so that it stays clean, and hang it up as soon as you reach your hotel.',
  },
  { type: 'h2', text: 'Coming home', id: 'home' },
  {
    type: 'p',
    text: 'Back in Mumbai, the coat goes from cold, dry air into humid air, and the moisture it picks up is what invites mould in storage. Brush it, and air it on a broad hanger for a day or two before it goes into the wardrobe. If winter is over where you live, have it cleaned before you put it away. [Our guide to caring for wool through the monsoon](/journal/wool-that-lasts) covers the rest.',
  },
]

const travel: JournalStory = {
  slug: 'packing-for-a-winter-city-break',
  href: '/journal/packing-for-a-winter-city-break',
  title: 'How to pack for a winter city break',
  description:
    'A week in a European winter with one coat, a few knits and a single cabin bag: what to wear on the plane, what to fold and what to leave at home.',
  standfirst:
    'A week in London or Paris in December, with one coat, a few knits and a single cabin bag. What to wear on the plane, what to fold, and what to leave at home.',
  category: 'Travel',
  side: 'women',
  readMinutes: readingMinutes(travelBlocks),
  author: AUTHOR,
  photographer: COTTONBRO,
  date: '2026-10-23',
  hero: {
    src: '/images/products/ink-coat/5-fog.jpg',
    alt: 'A woman in a long black wool coat stands in fog among tall dried stems, her arms folded against the cold',
    title: 'The Ink Coat in double-faced wool.',
    caption: modelLine(177, 'S'),
  },
  theme: 'slate',
  blocks: travelBlocks,
  productSlugs: ['the-ink-coat', 'the-roll-neck', 'the-bias-slip', 'the-driving-gloves'],
  readNext: 'making-the-reading-coat',
}

return [travel, readingCoat, oneLayer, fitting, wool].sort((a, b) => b.date.localeCompare(a.date))
}

/** Newest first. */
export const journalStories: JournalStory[] = journalStoriesWith(startingFacts)

export function getStory(slug: string): JournalStory | undefined {
  return journalStories.find((s) => s.slug === slug)
}
