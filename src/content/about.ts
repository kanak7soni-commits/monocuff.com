/**
 * The house pages: /about and /credits. About says what monocuff makes and how it works, in the
 * voice (MONOCUFF.md §2.5, §8): shirts only, for men, in five cloths and two fits, the price range,
 * how cloth is chosen, the sizes and the help with them, delivery and returns (facts from the
 * settings), and made in India. It names no city of making, no workshop and no founders, as none is
 * known yet (DESIGN.md §16). The price range is written as words, not a fact: change it here, or in
 * the office, if the prices move outside it. monocuff has no atelier to visit and offers no
 * fittings, alterations or repairs, and has no careers page (MONOCUFF.md §8): their pages are gone,
 * and an old address of one answers 404.
 */

import images from '@/data/images.json'
import { startingFacts, type FactValues } from '@/lib/site/facts'
import type { ContentPage, TableRow } from './types'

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

/**
 * The credited photographs' labels on /credits. They are editorial stand-ins (design/DESIGN.md §16)
 * until the shop's own photographs arrive; the product photographs are the generated flat-lays,
 * made by monocuff and so not credited.
 */
const NAMED: Record<string, string> = {
  '/images/editorial/atelier-cutting.jpg': 'Cutting wool with shears',
  '/images/editorial/atelier-tools.jpg': 'A pattern laid out with tailor’s tools',
  '/images/editorial/driving-gloves-still-life.jpg': 'Leather gloves, still life',
  '/images/editorial/lambswool-knit.jpg': 'Lambswool, up close',
  '/images/editorial/loden-folded.jpg': 'Loden, folded',
  '/images/editorial/reading-coat-collar.jpg': 'A loden coat, the collar',
  '/images/editorial/reading-coat-newspaper.jpg': 'A loden coat, with a newspaper',
  '/images/editorial/reading-coat-seated.jpg': 'A loden coat, seated',
  '/images/editorial/reading-coat-wide.jpg': 'A loden coat, seated among dried grasses',
  '/images/editorial/wool-flannel.jpg': 'Wool flannel, up close',
}

/** "Wool flannel, up close" for "/images/editorial/wool-flannel.jpg"; the address itself for a photograph not named here. */
export function photographLabel(src: string): string {
  return NAMED[src] ?? src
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
        src: '/images/products/the-oxford-shirt/white-front.jpg',
        alt: 'The Oxford Shirt in white, laid flat, seen from the front',
        title: 'The Oxford Shirt in white.',
        caption: 'Oxford cotton, with a button-down collar.',
      },
      {
        type: 'p',
        text: 'Oxford shirts for every day, linen shirts for the heat, Cuban collar shirts for the weekend, poplin shirts for the office, and denim and chambray for everything in between. Every shirt costs between ₹699 and ₹1,199, GST included.',
      },
      {
        type: 'p',
        text: 'There are two fits. Most of our shirts are a regular fit, with a curved hem that works tucked in or left out. The Cuban collar shirts are relaxed and boxy, with a straight hem, made to be worn untucked.',
      },

      { type: 'h2', text: 'How we choose cloth', id: 'cloth' },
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
        text: `The pictures of our shirts and fabrics are illustrations made by ${f.name}, until photography is ready. Other photographs are by cottonbro studio and other photographers on Pexels, used under the [Pexels licence](https://www.pexels.com/license/), and colour-graded for this site.`,
      },
      {
        type: 'table',
        caption: 'Photographs used on this website',
        head: ['Photograph', 'Credit'],
        // Every photograph the shop shows. It sells men only (MONOCUFF.md §3), so no row waits for
        // a side to open.
        rows: creditedPhotographs.map((p): TableRow => {
          const credit = p.photographer ?? 'Pexels'
          return { cells: [p.label, p.url ? `[${credit}](${p.url})` : credit] }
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
