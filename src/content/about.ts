/**
 * The About pages: /about and /credits. About is the company page, in the professional voice
 * (design/brand/voice.md, STITCHFORD.md §2.5): who Stitchford is, its range and prices, how it
 * chooses fabrics, fit and sizing, delivery and returns (facts from the settings), made in India and
 * the company's details. It says what the shop offers, never what it leaves out, and stays true when
 * another product joins the range: what holds for shirts alone says "our shirts". It names no city of
 * making, no workshop and no founders, as none is known yet (DESIGN.md §16). The price range is
 * written as words, not a fact: change it here, or in the office, if the prices move outside it.
 * Stitchford has no atelier to visit and offers no fittings, alterations or repairs, and has no
 * careers page (STITCHFORD.md §8): their pages are gone, and an old address of one answers 404.
 */

import images from '@/data/images.json'
import type { BuiltInImage } from '@/lib/images'
import { startingFacts, type FactValues } from '@/lib/site/facts'
import { builtInName } from '@/lib/site/media'
import type { ContentPage, TableRow } from './types'

/* ------------------------------------------------------------------------------------------ */
/* Credits. Photographs are listed from src/data/images.json, so every photograph on the site    */
/* is credited; the test checks this.                                                            */
/* ------------------------------------------------------------------------------------------ */

/** Where each licence a photograph is used under can be read, for the link beside it on /credits. */
export const LICENCES: Record<string, string> = {
  'Pexels licence': 'https://www.pexels.com/license/',
  'Unsplash licence': 'https://unsplash.com/license',
}

/** "Folded shirts on shelves" for "/images/editorial/folded-shirts-on-shelves.jpg": the file names say what each shows. */
export function photographLabel(src: string): string {
  return builtInName(src)
}

/**
 * Every photograph in images.json, one row each: the editorial photographs scripts/images/grade.mjs
 * records with their photographer, the page they came from and their licence. They are stand-ins
 * (design/DESIGN.md §16) until the shop's own photographs arrive. The store's own pictures (the
 * generated flat-lays and swatches, the drawings and the share image) carry no source and are left
 * out: they are made by Stitchford, as the page says.
 */
export const creditedPhotographs = Object.entries(images as Record<string, BuiltInImage>)
  .filter(([, v]) => Boolean(v.source))
  .map(([src, v]) => ({
    src,
    label: photographLabel(src),
    photographer: v.credit ?? '',
    url: v.source ?? '',
    licence: v.licence ?? '',
    licenceUrl: v.licence ? (LICENCES[v.licence] ?? null) : null,
  }))

/** The About pages, with each fact's value from `f` (src/lib/site/facts.ts). */
export function housePagesWith(f: FactValues): ContentPage[] {
  /* ------------------------------------------------------------------------------------------ */

  const aboutPage: ContentPage = {
    slug: 'about',
    href: '/about',
    section: 'house',
    title: `About ${f.name}`,
    description: `${f.name} is an Indian menswear company offering comfortable shirts in breathable fabrics, with delivery across India and free returns within ${f.returnDays} days.`,
    intro: `${f.name} is an Indian menswear company. We offer comfortable, versatile clothing for work, weekends and special occasions, and deliver across India.`,
    blocks: [
      { type: 'h2', text: 'Our range', id: 'range' },
      {
        type: 'image',
        layout: 'aside',
        src: '/images/editorial/folded-shirts-on-shelves.jpg',
        alt: 'Folded shirts stacked on wooden shelves, collars to the front, in plain blues, stripes, checks, pink and white',
        caption: 'Folded shirts in plain colours, stripes and checks.',
      },
      {
        type: 'p',
        text: 'Our range includes button-down Oxford shirts for everyday wear, breathable linen shirts for warm weather, relaxed Cuban collar shirts for the weekend, formal shirts in crisp poplin for the office, and casual shirts in denim and chambray.',
      },
      {
        type: 'p',
        text: 'Choose from plain colours, stripes and pinstripes, in sizes S to 3XL. Our shirts are priced from ₹699 to ₹1,199, including GST.',
      },

      { type: 'h2', text: 'Our fabrics', id: 'fabrics' },
      {
        type: 'p',
        text: 'We choose our fabrics for comfort in the Indian climate. We consider how well each one breathes in warm weather, how easy it is to wash and iron, and how well it keeps its look over time. Our shirts are made from 100% cotton or a breathable blend of linen and cotton.',
      },
      {
        type: 'p',
        text: 'Visit [Fabrics](/fabrics) for the weight, origin and care of each one, or compare them in our [guide to Oxford, poplin and linen](/journal/oxford-poplin-or-linen).',
      },

      { type: 'h2', text: 'Fit and sizing', id: 'sizes' },
      {
        type: 'image',
        layout: 'aside',
        src: '/images/editorial/man-in-a-teal-shirt.jpg',
        alt: 'A man in a loose teal shirt with a chest pocket, worn untucked over matching trousers, standing against a pale wall with his arms folded',
        caption: 'A teal shirt, worn untucked.',
      },
      {
        type: 'p',
        text: 'Most of our shirts have a regular fit with a curved hem, and can be worn tucked in or untucked. Our Cuban collar shirts have a relaxed, boxy fit with a straight hem, and are designed to be worn untucked.',
      },
      {
        type: 'p',
        text: `Our sizes run from S (38) to 3XL (48), where the number is the chest measurement in inches. Garment measurements are listed on every product page, and our [size guide](/help/size-guide) explains how to measure yourself. If you are unsure of your size, [chat with us on WhatsApp](${f.whatsappHref}) and our customer care team will help you choose.`,
      },

      { type: 'h2', text: 'Delivery and returns', id: 'service' },
      {
        type: 'p',
        text: `Standard delivery is ${f.deliveryCharges}. Orders are dispatched on the next working day. You can pay by UPI, credit or debit card, net banking or cash on delivery.`,
      },
      {
        type: 'p',
        text: `Returns and size exchanges are free within ${f.returnDays} days of delivery, with doorstep pickup. See [Delivery](/help/delivery) and [Returns & exchanges](/help/returns) for details.`,
      },

      { type: 'h2', text: 'Made in India', id: 'made' },
      {
        type: 'p',
        text: 'Our shirts are made in India. Every product page lists the fabric composition, care instructions, country of origin, and month and year of manufacture.',
      },

      { type: 'h2', text: 'Company information', id: 'who' },
      {
        type: 'p',
        text: `${f.name} is operated by ${f.legalName}, with its registered office at ${f.registeredOffice}. You can [contact customer care](/help/contact) by phone, on WhatsApp or by email, ${f.hours}.`,
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

  const creditsPage: ContentPage = {
    slug: 'credits',
    href: '/credits',
    section: 'house',
    title: 'Credits',
    description: `Credits and licences for the photographs, postal code data and typefaces used on the ${f.name} website.`,
    intro: 'Credits and licences for the photographs, data and typefaces used on this website.',
    blocks: [
      { type: 'h2', text: 'Photography', id: 'photography' },
      {
        type: 'p',
        // The drawings are the shop's own for good; only the generated pictures wait for photography.
        text: `The product and fabric images and the technical drawings on this website are illustrations created by ${f.name}. The photographs listed below are used under the licences shown and have been colour-graded for this website.`,
      },
      {
        type: 'table',
        caption: 'Photographs used on this website',
        head: ['Photograph', 'Photographer', 'Licence'],
        // Every photograph the shop shows, with the page it came from. It sells men only
        // (STITCHFORD.md §3), so no row waits for a side to open.
        rows: creditedPhotographs.map(
          (p): TableRow => ({ cells: [p.label, `[${p.photographer}](${p.url})`, p.licenceUrl ? `[${p.licence}](${p.licenceUrl})` : p.licence] }),
        ),
      },

      { type: 'h2', text: 'PIN code data', id: 'pin-codes' },
      {
        type: 'p',
        text: 'Our delivery estimates, and the city and state shown for a PIN code, are based on postal code data from [GeoNames](https://www.geonames.org/). The data has been adapted for this website and is used under the [Creative Commons Attribution 4.0 International licence](https://creativecommons.org/licenses/by/4.0/).',
      },

      { type: 'h2', text: 'Typefaces', id: 'typefaces' },
      {
        type: 'p',
        text: 'Headings, product names and journal articles are set in [Albert Sans](https://github.com/usted/Albert-Sans) by the Albert Sans Project Authors, and our logo is based on the same typeface. Other text, prices and navigation are set in [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) by Schibsted. Both typefaces are used under the [SIL Open Font License](https://openfontlicense.org/).',
      },
    ],
  }

  return [aboutPage, creditsPage]
}

export const housePages: ContentPage[] = housePagesWith(startingFacts)

export function getHousePage(slug: string): ContentPage | undefined {
  return housePages.find((p) => p.slug === slug)
}
