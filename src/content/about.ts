/**
 * The house pages: /about, /about/atelier, /about/careers, /services/fittings, /gift-cards and
 * /credits. The making story (a family workshop in Guimarães since 2014) and the Mumbai atelier
 * are stand-ins from design/DESIGN.md §16.
 */

import images from '@/data/images.json'
import { startingFacts, type FactValues } from '@/lib/site/facts'
import type { ContentPage, Side, TableRow } from './types'

/* ------------------------------------------------------------------------------------------ */
/* Credits. Photographs are listed from src/data/images.json, so every photograph on the site    */
/* is credited; the test checks this.                                                            */
/* ------------------------------------------------------------------------------------------ */

interface ImageEntry {
  credit: string
  pexelsId: number
  width: number
  height: number
}

const PRODUCT_NAMES: Record<string, string> = {
  'ink-coat': 'The Ink Coat',
  'field-trench': 'The Field Trench',
  'check-overcoat': 'The Check Overcoat',
  'bias-slip': 'The Bias Slip',
  'ecru-trench': 'The Ecru Trench',
  'swing-trench': 'The Swing Trench',
  'roll-neck': 'The Roll-neck',
  'driving-gloves': 'The Driving Gloves',
  'reading-coat': 'The Reading Coat',
  'moss-crew': 'The Moss Crew',
  'merino-crew': 'The Merino Crew',
}

const VIEWS: Record<string, string> = {
  'full-length': 'full length',
  front: 'from the front',
  back: 'from the back',
  fabric: 'the fabric, up close',
  fog: 'arms folded, in fog',
  'fog-full-length': 'full length, in fog',
  main: '',
  portrait: 'portrait',
  detail: 'worn under a coat',
  'still-life': '',
  turn: 'from the side',
  holding: 'worn open',
  seated: 'seated',
  collar: 'the collar',
  'arms-folded': 'arms folded',
}

const NAMED: Record<string, string> = {
  '/images/editorial/atelier-cutting.jpg': 'Cutting wool with shears',
  '/images/editorial/atelier-threading.jpg': 'Threading a needle',
  '/images/editorial/atelier-tools.jpg': 'A pattern laid out with tailor’s tools',
  '/images/editorial/field-trench-landscape.jpg': 'The Field Trench, among branches',
  '/images/editorial/layered-for-evening.jpg': 'The Bias Slip, with a trench',
  '/images/editorial/reading-coat-newspaper.jpg': 'The Reading Coat, with a newspaper',
  '/images/editorial/reading-coat-wide.jpg': 'The Reading Coat, seated among dried grasses',
  '/images/editorial/women-hero-fog.jpg': 'The Ink Coat, in fog, seen from a distance',
  '/images/fabrics/double-faced-wool.jpg': 'Double-faced wool, up close',
  '/images/fabrics/irish-linen.jpg': 'Irish linen, up close',
  '/images/fabrics/lambswool.jpg': 'Lambswool, up close',
  '/images/fabrics/loden.jpg': 'Loden, folded',
  '/images/fabrics/melton.jpg': 'Melton wool, up close',
  '/images/fabrics/washed-silk.jpg': 'Washed silk, up close',
  '/images/fabrics/wool-flannel.jpg': 'Wool flannel, up close',
}

/** The products of each side, by the folder their photographs are in (the Driving Gloves are for both). */
const PRODUCT_SIDES: Record<string, Side> = {
  'ink-coat': 'women',
  'field-trench': 'women',
  'check-overcoat': 'women',
  'bias-slip': 'women',
  'ecru-trench': 'women',
  'swing-trench': 'women',
  'roll-neck': 'women',
  'reading-coat': 'men',
  'moss-crew': 'men',
  'merino-crew': 'men',
}

/** The editorial photographs and swatches shown only while one side is open (its home page, its stories, its fabrics). */
const PHOTOGRAPH_SIDES: Record<string, Side> = {
  '/images/editorial/women-hero-fog.jpg': 'women',
  '/images/editorial/field-trench-landscape.jpg': 'women',
  '/images/editorial/layered-for-evening.jpg': 'women',
  '/images/editorial/reading-coat-newspaper.jpg': 'men',
  '/images/editorial/reading-coat-wide.jpg': 'men',
  '/images/fabrics/double-faced-wool.jpg': 'women',
  '/images/fabrics/washed-silk.jpg': 'women',
  '/images/fabrics/lambswool.jpg': 'men',
}

/** The side a photograph is shown for, or null when the shop shows it whichever sides are open. */
export function photographSide(src: string): Side | null {
  const product = /^\/images\/products\/([^/]+)\//.exec(src)?.[1]
  if (product) return PRODUCT_SIDES[product] ?? null
  return PHOTOGRAPH_SIDES[src] ?? null
}

/** "The Ink Coat, full length" from "/images/products/ink-coat/1-full-length.jpg". */
export function photographLabel(src: string): string {
  const named = NAMED[src]
  if (named) return named
  const m = src.match(/^\/images\/products\/([^/]+)\/\d+-([^/.]+)\.jpg$/)
  const name = m && PRODUCT_NAMES[m[1]!]
  if (!m || !name) return src
  const view = VIEWS[m[2]!]
  return view ? `${name}, ${view}` : name
}

/**
 * Every photograph in images.json not made by monocuff (the technical drawings are), one row per
 * photograph: the same Pexels photograph served at two paths is credited once. `url` is null
 * when images.json does not record the Pexels id.
 */
export const creditedPhotographs = Object.entries(images as Record<string, ImageEntry>)
  .filter(([, v]) => v.credit !== 'monocuff')
  .filter(([, v], i, all) => v.pexelsId === 0 || all.findIndex(([, w]) => w.pexelsId === v.pexelsId) === i)
  .map(([src, v]) => ({
    src,
    label: photographLabel(src),
    photographer: v.credit === 'cottonbro studio' ? 'cottonbro studio' : null,
    url: v.pexelsId > 0 ? `https://www.pexels.com/photo/${v.pexelsId}/` : null,
  }))


/** The house pages, with each fact's value from `f` (src/lib/site/facts.ts). */
export function housePagesWith(f: FactValues): ContentPage[] {
  const s = f
  const whatsapp = (label: string) => `[${label}](${f.whatsappHref})`

  /* ------------------------------------------------------------------------------------------ */

  const aboutPage: ContentPage = {
    slug: 'about',
    href: '/about',
    section: 'house',
    title: `About ${f.name}`,
    description:
      'Coats, knitwear and the pieces worn with them, for winter in India and travel abroad. Made in Portugal, Italy and Scotland, and looked after in Mumbai.',
    // Each side's wording where a sentence names a fabric or a place only one side's pieces use (spec/SIDES.md §12.4).
    descriptionOneSide: {
      women: 'Coats, knitwear and the pieces worn with them, for winter in India and travel abroad. Made in Portugal and Italy, and looked after in Mumbai.',
    },
    intro:
      `${f.name} makes coats, knitwear and the pieces worn with them, for winter in India and travel abroad. We are based in Mumbai, at an atelier in Kala Ghoda.`,
    blocks: [
      {
        type: 'p',
        text: 'Our coats are cut and sewn in Guimarães, in the north of Portugal, by the family workshop that has made them since 2014. The fabric comes from mills that each do one thing well: double-faced wool from Biella, loden from the Tyrol, Shetland wool for our check, and tightly woven cotton for the trenches. Our knitwear is made in Italy and the Scottish Borders, and our gloves in Italy.',
        oneSide: {
          women:
            'Our coats are cut and sewn in Guimarães, in the north of Portugal, by the family workshop that has made them since 2014. The fabric comes from mills that each do one thing well: double-faced wool from Biella, Shetland wool for our check, and tightly woven cotton for the trenches. Our knitwear and our gloves are made in Italy.',
          men: 'Our coats are cut and sewn in Guimarães, in the north of Portugal, by the family workshop that has made them since 2014. The fabric comes from mills that each do one thing well, such as the loden from the Tyrol that our overcoats are cut from. Our knitwear is made in Italy and the Scottish Borders, and our gloves in Italy.',
        },
      },
      {
        type: 'image',
        layout: 'wide',
        src: '/images/editorial/reading-coat-wide.jpg',
        alt: 'A man in a long loden overcoat sits on a rock among dried grasses, in front of a rust-coloured wall',
        title: 'The Reading Coat in loden wool.',
        caption: 'Cut and sewn in Guimarães, Portugal.',
        shownWhen: ['both', 'men'],
      },
      {
        type: 'image',
        layout: 'wide',
        src: '/images/editorial/field-trench-landscape.jpg',
        alt: 'A woman in an olive belted trench coat stands among bare branches and daffodils against a pale grey wall',
        title: 'The Field Trench in waxed cotton.',
        caption: 'Cut and sewn in Guimarães, Portugal.',
        shownWhen: ['women'],
      },

      { type: 'h2', text: 'What we make', id: 'range' },
      {
        type: 'p',
        text: 'Coats are the centre of the range: long wool and loden coats for a Delhi December or a winter abroad, and cotton trenches for milder cities and the monsoon. Around them are the pieces we wear with them: fine merino and lambswool knits, washed-silk slips, cotton and linen shirts, and leather gloves.',
        oneSide: {
          women:
            'Coats are the centre of the range: long wool coats for a Delhi December or a winter abroad, and cotton trenches for milder cities and the monsoon. Around them are the pieces we wear with them: fine merino knits, washed-silk slips, cotton and linen shirts, and leather gloves.',
          men: 'Coats are the centre of the range: long loden and wool coats for a Delhi December or a winter abroad. Around them are the pieces we wear with them: fine merino and lambswool knits, cotton and linen shirts, and leather gloves.',
        },
      },
      {
        type: 'p',
        text: '[Shop by fabric](/fabrics) to see where each fabric is woven, its weight and what we make from it.',
      },

      { type: 'h2', text: 'How it is made', id: 'making' },
      {
        type: 'p',
        text: 'Each coat is cut one layer at a time, so that the nap of the fabric runs the same way on every piece. Inside seams are bound in cotton tape, buttons are sewn on a thread shank so they sit clear of the fabric, and hems are finished by hand. [Notes from the cutting table](/journal/making-the-reading-coat) follows one coat from the mill to Mumbai.',
        oneSide: {
          women:
            'Each coat is cut one layer at a time, so that the nap of the fabric runs the same way on every piece. Inside seams are bound in cotton tape, buttons are sewn on a thread shank so they sit clear of the fabric, and hems are finished by hand. [Why we still cut one layer at a time](/journal/why-we-cut-one-layer-at-a-time) explains the reasons.',
        },
      },

      { type: 'h2', text: 'After you buy', id: 'service' },
      {
        type: 'p',
        text: `Delivery and returns are complimentary across India, as are sleeve and hem alterations within ${f.alterationDays} days. We repair what we make for as long as you wear it, at [our atelier](/about/atelier) or by courier from anywhere in India.`,
      },

      { type: 'h2', text: 'What the label tells you', id: 'labels' },
      {
        type: 'p',
        text: 'Every product page names the country where the piece was made, the fabric and where it was woven, and the care instructions exactly as they appear on the label sewn inside.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const atelierPage: ContentPage = {
    slug: 'atelier',
    href: '/about/atelier',
    section: 'house',
    title: 'The atelier',
    description:
      `Our atelier on Rampart Row, Kala Ghoda, Mumbai, where we fit, alter and repair ${f.name} pieces, and the family workshop in Guimarães that makes our coats.`,
    intro: `${f.atelierName} at ${f.atelierShortAddress} is where we fit, alter and repair ${f.name} pieces, and where you can try the season’s coats before you buy.`,
    actions: [{ label: 'Book a fitting', href: '/services/fittings' }],
    blocks: [
      { type: 'h2', text: 'In Mumbai', id: 'mumbai' },
      {
        type: 'p',
        text: 'The atelier is on Rampart Row in Kala Ghoda, a short walk from Churchgate and Chhatrapati Shivaji Maharaj Terminus. Our tailors fit and alter coats, shorten sleeves and hems, replace buttons and linings, and mend moth holes and worn pockets. Our client advisors look after orders, returns and gift wrapping.',
      },
      {
        type: 'dl',
        items: [
          { term: 'Address', text: `${f.atelierName}, ${f.atelierAddress}` },
          { term: 'Opening hours', text: 'Monday to Saturday, 10 am to 7 pm. Closed on Sundays.' },
          { term: 'Phone', text: f.phoneLink },
          { term: 'WhatsApp', text: whatsapp('Chat with a client advisor') },
        ],
      },
      {
        type: 'p',
        text: 'You are welcome to visit without an appointment. To be sure a tailor is free for a fitting, please book ahead.',
      },

      { type: 'h2', text: 'In Guimarães', id: 'guimaraes' },
      {
        type: 'image',
        layout: 'aside',
        src: '/images/editorial/atelier-tools.jpg',
        alt: 'Hands pinning a paper pattern to black cloth, beside gold shears, tape measures and a tray of pins',
        title: 'Before the chalk.',
        caption: 'The pattern is laid flat on the cloth and checked against the direction of the nap.',
      },
      {
        type: 'p',
        text: 'Our coats are cut and sewn in Guimarães, in the north of Portugal, by a family workshop that has made them since 2014. The Ave valley around the town is the centre of Portugal’s textile industry, and the workshop’s cutters still lay out each coat by hand on a long table, chalk around a card pattern and cut with shears.',
      },
      {
        type: 'p',
        text: `Every inside seam of a ${f.name} coat is bound in cotton tape, buttons are sewn on a thread shank tall enough to sit clear of the fabric, and hems are felled by hand. Each coat is steamed, hung overnight and checked against its pattern before it is sent to Mumbai.`,
      },

      { type: 'h2', text: 'Fittings and repairs', id: 'services' },
      {
        type: 'p',
        text: `Sleeve and hem alterations are complimentary within ${f.alterationDays} days of delivery. After that, we alter and repair ${f.name} pieces for as long as you wear them, charging only for materials and the tailor’s time. Read about [fittings and repairs](/services/fittings).`,
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const careersPage: ContentPage = {
    slug: 'careers',
    href: '/about/careers',
    section: 'house',
    title: 'Careers',
    description: `Working at ${f.name}: tailors, client advisors and the team in our Mumbai atelier, and how to apply.`,
    intro: 'We are a small team in Mumbai, working closely with the workshop in Portugal that makes our coats.',
    blocks: [
      {
        type: 'p',
        text: 'We hire tailors with experience of coats and outerwear, client advisors who enjoy looking after people, and colleagues for our studio, packing and dispatch. We hire a few people each year, and we are always glad to hear from good tailors.',
      },
      { type: 'h2', text: 'How to apply', id: 'apply' },
      {
        type: 'p',
        text: `Send a short letter and your CV to [${s.careersEmail}](mailto:${s.careersEmail}), and tell us which kind of work you are looking for. For tailoring roles, please include photographs of garments you have made or altered.`,
      },
      {
        type: 'p',
        text: 'We read every application and reply to each one. Your application is used only to consider you for work with us; see our [privacy policy](/legal/privacy).',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const fittingsPage: ContentPage = {
    slug: 'fittings',
    href: '/services/fittings',
    section: 'house',
    title: 'Fittings & repairs',
    description: `Fittings at our Mumbai atelier, or by video anywhere in India. Sleeve and hem alterations are complimentary within ${f.alterationDays} days, and we repair what we make.`,
    intro: `Fittings at our Mumbai atelier, or by video from anywhere in India. Sleeve and hem alterations are complimentary within ${f.alterationDays} days of delivery, and we repair what we make for as long as you wear it.`,
    actions: [
      { label: 'Book on WhatsApp', href: f.whatsappHref },
      { label: `Call ${f.phone}`, href: f.phoneHref },
    ],
    blocks: [
      { type: 'h2', text: 'Book a fitting', id: 'book' },
      {
        type: 'p',
        text: `Call ${f.phoneLink} or message us on ${whatsapp('WhatsApp')}, ${f.hours}. Tell us which pieces you would like to fit, and whether you would like to come to the atelier or see us by video, and we will find a time.`,
      },

      { type: 'h2', text: 'At the atelier', id: 'in-person' },
      {
        type: 'p',
        text: `A fitting at ${f.atelierShortAddress} takes ${s.fittingLength}. Bring the piece, and the clothes and shoes you mean to wear with it: a jumper under a coat changes where the sleeve falls, and a heel changes where the hem should end. A tailor checks the fit, pins the sleeves and hem, and tells you plainly what can be changed and what cannot.`,
        oneSide: {
          men: `A fitting at ${f.atelierShortAddress} takes ${s.fittingLength}. Bring the piece, and the clothes and shoes you mean to wear with it: a jumper under a coat changes where the sleeve falls, and a thicker sole changes where the hem should end. A tailor checks the fit, pins the sleeves and hem, and tells you plainly what can be changed and what cannot.`,
        },
      },
      {
        type: 'p',
        text: 'If you have not yet bought and are between sizes, tell us when you book and we will have both ready.',
      },

      { type: 'h2', text: 'By video', id: 'video' },
      {
        type: 'p',
        text: 'If you are not in Mumbai, we fit by video call on WhatsApp. You will need good daylight, a phone propped at chest height, a tape measure and, if possible, someone to help. The tailor watches you turn, sit and reach forward, then guides you as you fold the sleeves and hem to the right length and pin them with safety pins. We collect the piece from your door, alter it and send it back. Video fittings are not recorded.',
      },

      { type: 'h2', text: 'Alterations', id: 'alterations' },
      {
        type: 'p',
        text: `Sleeve and hem alterations are complimentary within ${f.alterationDays} days of delivery. Other alterations, such as taking in the waist of a coat, are quoted before we begin. Most are ready within ${s.alterationTurnaround}, and we return them by courier at no charge, or you can collect them from the atelier.`,
      },
      {
        type: 'note',
        text: 'An altered item cannot be returned. If you are unsure of the size, please exchange it before it is altered.',
      },

      { type: 'h2', text: 'Repairs', id: 'repairs' },
      {
        type: 'p',
        text: `We repair ${f.name} pieces for as long as you wear them, and charge only for the materials and the tailor’s time. The repairs we are most often asked for are:`,
      },
      {
        type: 'list',
        items: [
          'Relining a coat, or just its sleeves',
          'Replacing lost or broken buttons',
          'Mending moth holes and worn edges by reweaving',
          'Replacing worn pocket bags',
          'Re-sewing a hem or a seam binding that has come loose',
        ],
      },
      {
        type: 'p',
        text: 'We look at each piece and send you a quote before we begin, and nothing is done until you approve it. To book a repair, contact a client advisor or start from the order in [your account](/account). If you are outside Mumbai, we collect the piece from your door and return it by courier.',
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const giftCardsPage: ContentPage = {
    slug: 'gift-cards',
    href: '/gift-cards',
    section: 'house',
    title: 'Gift cards',
    description: `A ${f.name} gift card from ${f.giftCardFrom}, sent by email or in a gift box, to spend with our client advisors or at our Mumbai atelier within ${s.giftCardValidityMonths} months.`,
    intro: `A ${f.name} gift card, from ${f.giftCardFrom}, sent by email or in a gift box. Our client advisors arrange gift cards by phone and on WhatsApp, and they can be spent on orders placed with them or at our atelier in Mumbai.`,
    // Gift cards are not yet sold or redeemed in the online checkout, so the page sends shoppers to
    // client services, which can do both (the terms cover orders by phone and WhatsApp).
    actions: [
      { label: 'Order a gift card on WhatsApp', href: f.whatsappHref },
      { label: `Call ${f.phone}`, href: f.phoneHref },
    ],
    blocks: [
      { type: 'h2', text: 'Sending a gift card', id: 'sending' },
      {
        type: 'p',
        text: `Tell a client advisor the amount, from ${f.giftCardFrom}, who the card is for and your message, and pay by UPI, card or net banking. An e-gift card is emailed to the person you choose, with your message, as soon as you have paid. A gift box holds a printed card and your message, written by hand, and is delivered free with standard delivery, or by express delivery for ${f.expressFee} in ${f.expressCities}.`,
      },
      {
        type: 'p',
        text: 'There is no GST on a gift card itself. GST is included in the price of whatever it is spent on, and shown on that order’s invoice.',
      },

      { type: 'h2', text: 'Using a gift card', id: 'using' },
      {
        type: 'p',
        text: `To pay with a gift card, place your order with a client advisor on ${f.phoneLink} or on ${whatsapp('WhatsApp')} and give them the 16-digit number from the back of the card, or from the email. The balance is taken off your order, and you can pay the rest by UPI, card, net banking or EMI. Anything left on the card stays there for your next order.`,
      },
      {
        type: 'p',
        text: 'At the atelier, show the card or the email to a client advisor. To check a balance, ask a client advisor.',
      },

      { type: 'h2', text: 'Good to know', id: 'terms' },
      {
        type: 'list',
        items: [
          `Gift cards are valid for ${s.giftCardValidityMonths} months from the date they are issued.`,
          'A gift card can be used across several orders until the balance is spent.',
          'Gift cards cannot be exchanged for cash or used to buy another gift card.',
          `If you return something bought with a gift card, the refund goes back to the gift card, or you can take it as ${f.name} credit.`,
          'Keep a gift card as safely as cash. If one is lost, contact us with the order number it was bought with, and we will block the balance and issue a new card.',
        ],
      },
      {
        type: 'p',
        text: 'Gift cards are sold under our [Terms of sale](/legal/terms#gift-cards).',
      },
    ],
  }

  const creditsPage: ContentPage = {
    slug: 'credits',
    href: '/credits',
    section: 'house',
    title: 'Credits',
    description: 'The photographers, data and typefaces behind this website, with their licences.',
    intro: 'The photographs, data and typefaces used on this website, and the people who made them.',
    blocks: [
      { type: 'h2', text: 'Photography', id: 'photography' },
      {
        type: 'p',
        text: 'Photographs by cottonbro studio and other photographers on Pexels, used under the [Pexels licence](https://www.pexels.com/license/). Each has been colour-graded for this site.',
      },
      {
        type: 'table',
        caption: 'Photographs used on this website',
        head: ['Photograph', 'Credit'],
        // Only the photographs the shop shows in its state (SIDES.md §12.4): a photograph of one side's
        // pieces or pages is listed while that side is open; the loden swatch, which heads a story
        // for both, is "Wool cloth, folded" while the shop sells women only, as that story calls it.
        rows: creditedPhotographs.flatMap((p): TableRow[] => {
          const credit = p.photographer ?? 'Pexels'
          const cells = [p.label, p.url ? `[${credit}](${p.url})` : credit]
          const side = photographSide(p.src)
          if (p.src === '/images/fabrics/loden.jpg') {
            return [
              { cells, shownWhen: ['both', 'men'] },
              { cells: ['Wool cloth, folded', cells[1]!], shownWhen: ['women'] },
            ]
          }
          return [side ? { cells, shownWhen: ['both', side] } : { cells }]
        }),
      },

      { type: 'h2', text: 'PIN code data', id: 'pin-codes' },
      {
        type: 'p',
        text: 'The city and state we fill in from your PIN code, and our delivery estimates, use postal code data from [GeoNames](https://www.geonames.org/), adapted for this site and used under the [Creative Commons Attribution 4.0 International licence](https://creativecommons.org/licenses/by/4.0/).',
      },

      { type: 'h2', text: 'Typefaces', id: 'typefaces' },
      {
        type: 'p',
        text: 'Headings and stories are set in [Baskervville](https://github.com/anrt-type/ANRT-Baskervville), by ANRT, the Atelier National de Recherche Typographique in Nancy. Text, prices and navigation are set in [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), by Schibsted. Both are published under the [SIL Open Font License](https://openfontlicense.org/).',
      },
    ],
  }

  return [aboutPage, atelierPage, careersPage, fittingsPage, giftCardsPage, creditsPage]
}

export const housePages: ContentPage[] = housePagesWith(startingFacts)

export function getHousePage(slug: string): ContentPage | undefined {
  return housePages.find((p) => p.slug === slug)
}
