/**
 * The house pages: /about and /credits. The making story (a family workshop in Guimarães since
 * 2014) is a stand-in from design/DESIGN.md §16, until the content step writes monocuff's own.
 * monocuff has no atelier to visit and offers no fittings, alterations or repairs, and has no
 * careers page (MONOCUFF.md §8): their pages are gone, and an old address of one answers 404.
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
    description:
      'Coats, knitwear and the pieces worn with them, for winter in India and travel abroad. Made in Portugal, Italy and Scotland.',
    intro:
      `${f.name} makes coats, knitwear and the pieces worn with them, for winter in India and travel abroad. We are based in Mumbai.`,
    blocks: [
      {
        type: 'p',
        text: 'Our coats are cut and sewn in Guimarães, in the north of Portugal, by the family workshop that has made them since 2014. The fabric comes from mills that each do one thing well, such as the loden from the Tyrol that our overcoats are cut from. Our knitwear is made in Italy and the Scottish Borders, and our gloves in Italy.',
      },
      {
        type: 'image',
        layout: 'wide',
        src: '/images/editorial/reading-coat-wide.jpg',
        alt: 'A man in a long loden overcoat sits on a rock among dried grasses, in front of a rust-coloured wall',
        title: 'The Reading Coat in loden wool.',
        caption: 'Cut and sewn in Guimarães, Portugal.',
      },

      { type: 'h2', text: 'What we make', id: 'range' },
      {
        type: 'p',
        text: 'Coats are the centre of the range: long loden and wool coats for a Delhi December or a winter abroad. Around them are the pieces we wear with them: fine merino and lambswool knits, cotton and linen shirts, and leather gloves.',
      },
      {
        type: 'p',
        text: '[Shop by fabric](/fabrics) to see where each fabric is woven, its weight and what we make from it.',
      },

      { type: 'h2', text: 'How it is made', id: 'making' },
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
        text: 'Each coat is cut one layer at a time, so that the nap of the fabric runs the same way on every piece. Inside seams are bound in cotton tape, buttons are sewn on a thread shank so they sit clear of the fabric, and hems are finished by hand. [Notes from the cutting table](/journal/making-the-reading-coat) follows one coat from the mill to Mumbai.',
      },

      { type: 'h2', text: 'After you buy', id: 'service' },
      {
        type: 'p',
        text: `${f.freeDeliveryPromise}. Returns are free across India within ${f.returnDays} days, collected from your door.`,
      },

      { type: 'h2', text: 'What the label tells you', id: 'labels' },
      {
        type: 'p',
        text: 'Every product page names the country where the piece was made, the fabric and where it was woven, and the care instructions exactly as they appear on the label sewn inside.',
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
        text: 'Photographs by cottonbro studio and other photographers on Pexels, used under the [Pexels licence](https://www.pexels.com/license/). Each has been colour-graded for this site.',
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
