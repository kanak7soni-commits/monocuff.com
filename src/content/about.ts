/**
 * The About pages: /about and /credits. About says what Stitchford makes and how it works, in the
 * voice (STITCHFORD.md §2.5, §8): shirts only, for men, in five cloths and two fits, the price range,
 * how cloth is chosen, the sizes and the help with them, delivery and returns (facts from the
 * settings), and made in India. It names no city of making, no workshop and no founders, as none is
 * known yet (DESIGN.md §16). The price range is written as words, not a fact: change it here, or in
 * the office, if the prices move outside it. Stitchford has no atelier to visit and offers no
 * fittings, alterations or repairs, and has no careers page (STITCHFORD.md §8): their pages are gone,
 * and an old address of one answers 404.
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
    description: `We make men’s shirts and nothing else: five cloths, two fits and six sizes, made in India, with free returns within ${f.returnDays} days.`,
    intro: `${f.name} makes shirts for men, and nothing else. We sell them here, online, to anywhere in India we can deliver.`,
    blocks: [
      { type: 'h2', text: 'What we make', id: 'range' },
      {
        type: 'image',
        layout: 'aside',
        src: '/images/editorial/folded-shirts-on-shelves.jpg',
        alt: 'Folded shirts stacked on wooden shelves, collars to the front, in plain blues, stripes, checks, pink and white',
        title: 'Shirts, folded.',
        caption: 'Plain colours, stripes and checks.',
      },
      {
        type: 'p',
        text: 'Oxford shirts for every day, linen shirts for the heat, Cuban collar shirts for the weekend, poplin shirts for the office, and denim and chambray for everything in between. Every shirt costs between ₹699 and ₹1,199, GST included.',
      },
      {
        type: 'p',
        text: 'There are two fits. Most of our shirts are a regular fit, with a curved hem that works tucked in or left out. The Cuban collar shirts are relaxed and boxy, with a straight hem, made to be worn untucked.',
      },

      { type: 'h2', text: 'How we choose our fabrics', id: 'cloth' },
      {
        type: 'p',
        text: 'We choose a cloth for how it wears in Indian weather: how it breathes in the heat, how it washes at 30 °C, how much it creases and how it looks after many washes. There are five: Oxford cotton, cotton poplin, cotton-linen, denim and chambray. Every shirt is cotton, or cotton and linen, with no synthetic fibres.',
      },
      {
        type: 'p',
        text: '[Fabrics](/fabrics) gives each cloth’s weight, where it is woven and the shirts we make from it, and [Oxford, poplin or linen](/journal/oxford-poplin-or-linen) explains how they differ.',
      },

      { type: 'h2', text: 'Sizes, and help with them', id: 'sizes' },
      {
        type: 'p',
        text: `Six sizes, S to 3XL, each named for the chest it fits in inches, from S (38) to 3XL (48). Every product page gives the shirt’s own measurements, and the [size guide](/help/size-guide) shows how to measure yourself and a shirt you own. If you are between two sizes, [ask us on WhatsApp](${f.whatsappHref}) before you order.`,
      },

      { type: 'h2', text: 'Delivery and returns', id: 'service' },
      {
        type: 'p',
        text: `${f.freeDeliveryPromise}. Orders leave us on the next working day, and you can pay by UPI, card, net banking or cash on delivery. Returns are free within ${f.returnDays} days of delivery, collected from your door, and exchanging a shirt for another size is free too. [Delivery](/help/delivery) and [Returns & exchanges](/help/returns) have the details.`,
      },

      { type: 'h2', text: 'Made in India', id: 'made' },
      {
        type: 'p',
        text: 'Every shirt is made in India. Its product page gives the country of origin and the month and year it was made, with its composition and care instructions.',
      },

      { type: 'h2', text: 'Who we are', id: 'who' },
      {
        type: 'p',
        text: `${f.name} is run by ${f.legalName}, ${f.registeredOffice}. You can [contact us](/help/contact) by phone, WhatsApp or email, ${f.hours}.`,
      },
    ],
  }

  /* ------------------------------------------------------------------------------------------ */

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
        // The drawings are the shop's own for good; only the generated pictures wait for photography.
        text: `The drawings on this website are our own. The pictures of our shirts and fabrics are illustrations, also made by ${f.name}, until photography is ready. The other photographs are by the photographers below, each used under the licence beside it and colour-graded for this site.`,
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
        text: 'The city and state we fill in from your PIN code, and our delivery estimates, use postal code data from [GeoNames](https://www.geonames.org/), adapted for this site and used under the [Creative Commons Attribution 4.0 International licence](https://creativecommons.org/licenses/by/4.0/).',
      },

      { type: 'h2', text: 'Typefaces', id: 'typefaces' },
      {
        type: 'p',
        text: 'Headings, product names and stories are set in [Albert Sans](https://github.com/usted/Albert-Sans), by the Albert Sans Project Authors; our wordmark is cut from it. Text, prices and navigation are set in [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), by Schibsted. Both are published under the [SIL Open Font License](https://openfontlicense.org/).',
      },
    ],
  }

  return [aboutPage, creditsPage]
}

export const housePages: ContentPage[] = housePagesWith(startingFacts)

export function getHousePage(slug: string): ContentPage | undefined {
  return housePages.find((p) => p.slug === slug)
}
