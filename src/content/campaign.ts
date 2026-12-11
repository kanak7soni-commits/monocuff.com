/**
 * The starting content of the home pages (the office's Site, Home pages edits the live ones, stored
 * as the documents home.women, home.men and home.bands): for each side the photograph, the season's
 * headline and paragraph, the look shown in the photograph, the photograph beside "Shop by
 * category", the gifts and the words search engines show; and the bands both pages share (the
 * gifting band, the atelier band and Our services). Words follow the Home (women) and MHome (men)
 * boards; prices, counts and sizes come from the catalogue when the page is built. "Wording for one side" and the
 * Women gifts list follow spec/SIDES.md §5 and §5.1 (with both sides open the page reads as the
 * boards).
 */

import images from '@/data/images.json'
import { ILLUSTRATION_NOTE, isIllustration } from '@/lib/images'
import { startingFacts, withFacts, type FactValues } from '@/lib/site/facts'
import { store, type Side } from '@/theme/store'

export interface CampaignImage {
  /** A key of src/data/images.json. */
  src: string
  /** What is actually in the frame. */
  alt: string
  /** CSS object-position for the crop. */
  position?: string
}

/** A link shown as words. */
export interface CampaignLink {
  label: string
  href: string
}

export interface Campaign {
  /** The browser tab's and search results' title, before " | monocuff": "Women’s clothing". */
  title: string
  /** The side's home page in search results and link previews (at most 160 characters). */
  description: string
  /** The full-bleed photograph from 768 px. */
  hero: CampaignImage
  /** The phone's photograph (about 1 : 1.08), when a different frame suits a narrow screen. */
  phoneHero: CampaignImage
  /** The italic line under the photograph: "The Ink Coat in double-faced wool." The model's height and size come from the first piece of the look. */
  heroTitle: string
  /** Catalogue slugs of the pieces worn in the photograph, in order. */
  look: string[]
  /** The display headline, with the one word that carries the tailor's chalk mark. */
  headline: { text: string; chalk: string }
  intro: string
  /** The paragraph while the shop sells this side only (spec/SIDES.md §5): left out, the paragraph stands. */
  introOneSide?: { women?: string; men?: string }
  /** The one filled button, a full-scope link. */
  primary: CampaignLink
  /** The story behind the season. */
  secondary: CampaignLink
  /** The second link while the shop sells this side only (spec/SIDES.md §5). */
  secondaryOneSide?: { women?: CampaignLink; men?: CampaignLink }
  /** The product photographed beside "Shop by category". */
  categoryFeature: { slug: string; position?: string }
  /** Gift pieces for the gifting band, in order: the band shows the first two on sale, the first across two columns. */
  gifts: string[]
}

const credit = (src: string) => (images as Record<string, { credit?: string }>)[src]?.credit

/**
 * The end of a built-in picture's caption: "Photograph by cottonbro studio." for a credited
 * photographer; "An illustration until photography is ready." for a generated stand-in (the
 * store's own flat-lays, MONOCUFF.md §2.7); nothing for generic stock.
 */
export function photoCredit(src: string): string | null {
  if (isIllustration(src)) return ILLUSTRATION_NOTE
  const name = credit(src)
  return name && !/pexels/i.test(name) && name !== store.name ? `Photograph by ${name}.` : null
}

/**
 * Each side's campaign, with each fact's value from `f` (src/lib/site/facts.ts). The shop sells
 * men only (MONOCUFF.md §3): the women's campaign is a dormant copy of the men's, kept so a stored
 * document still parses, with no women's photograph or words. The photographs are the generated
 * flat-lays until the editorial photographs arrive.
 */
export function campaignsWith(f: FactValues): Record<Side, Campaign> {
  const shirts: Campaign = {
    title: 'Men’s shirts',
    description: 'Shirts for men in Oxford cotton, cotton-linen, poplin and denim, made in India, in sizes S to 3XL.',
    hero: {
      src: '/images/products/the-oxford-shirt/sky-front.jpg',
      alt: 'The Oxford Shirt in sky, laid flat, seen from the front',
      position: '50% 30%',
    },
    phoneHero: {
      src: '/images/products/the-oxford-shirt/sky-front.jpg',
      alt: 'The Oxford Shirt in sky, laid flat, seen from the front',
      position: '50% 40%',
    },
    heroTitle: 'The Oxford Shirt in sky.',
    look: ['the-oxford-shirt'],
    headline: { text: 'Shirts for every day', chalk: 'Shirts' },
    intro:
      `Oxford cotton for the office, cotton-linen for the heat, poplin for occasions and denim for the weekend. Every shirt is made in India, in sizes S to 3XL, and can be returned within ${f.returnDays} days.`,
    primary: { label: 'Shop Oxford shirts', href: '/men/oxford-shirts' },
    secondary: { label: 'See what is new', href: '/men/new-in' },
    categoryFeature: { slug: 'the-linen-shirt', position: '50% 30%' },
    gifts: ['the-chambray-shirt', 'the-cuban-collar-shirt'],
  }
  return { women: shirts, men: shirts }
}

export const campaigns: Record<Side, Campaign> = campaignsWith(startingFacts)

/** The announcement's first sentence (src/theme/store.ts): "Free delivery on orders of {{freeDeliveryFrom}} or more, …" */
export function firstSentence(text: string): string {
  return `${text.split('. ')[0]?.replace(/\.$/, '')}.`
}

/**
 * The gifting band on both home pages and its row under "Shop by category": the season's gifts,
 * with each fact's value from `f`. Its first line starts as the announcement's first sentence, whose
 * amounts and days are facts.
 */
export function giftingWith(f: FactValues) {
  return {
    /** Whether the band (and its row under Shop by category) shows, on both home pages. */
    on: true,
    title: 'Diwali gifts',
    /** The band's first line, under its title. */
    line: withFacts(firstSentence(store.announcement.text), f),
    /** The row in the category index that leads to the band. */
    categoryLabel: 'Diwali gifts',
    note: 'If a gift does not fit, it can be exchanged for another size at no charge.',
  }
}

export const gifting = giftingWith(startingFacts)

/** The atelier band, the same on both sides, with each fact's value from `f`. */
export function atelierWith(f: FactValues) {
  return {
    image: {
      src: '/images/editorial/atelier-threading.jpg',
      // No pronoun for the tailor (spec/SIDES.md §3, §12.4), as the fitting story describes the same photograph.
      alt: 'A tailor threads a needle at a work table, a tape measure around the neck',
    },
    caption: 'Threading a needle to sew on a button.',
    title: 'Finished by hand',
    // Stand-in words for a shirt workshop until the content step writes the band in monocuff's voice.
    intro: 'Every shirt is cut and sewn in India by a family workshop that we have worked with since 2014. Three details on each one are finished with care.',
    details: [
      { term: 'Felled seams', text: 'Side and sleeve seams are felled, so the shirt is as neat inside as out.' },
      { term: 'Shanked buttons', text: 'Each button is sewn on a thread shank, so it buttons easily and stays on.' },
      { term: 'Matched stripes', text: 'On a striped shirt the stripes meet across the placket and the pocket.' },
    ],
    services: `Fittings, alterations and repairs take place at our atelier in ${f.atelierArea}. Clients in other cities can book a fitting by video.`,
  }
}

export const atelier = atelierWith(startingFacts)

/**
 * The services band at the foot of both home pages (Our services), with each fact's value from
 * `f`. The days stay with their number, and "it" with "wear", on a no-break space, as the band has
 * always set them. Delivery is free from the free-delivery threshold (MONOCUFF.md §5): the amount is
 * stated in the delivery row, in the shop face, never in the sentence, which is set in the house face.
 */
export function servicesWith(f: FactValues) {
  return {
    title: 'Our services',
    sentence: `Returns are complimentary across India, as are sleeve and hem alterations within ${f.alterationDays}\u00a0days. We repair what we make for as long as you wear\u00a0it.`,
    fittingLink: 'Book a fitting',
    whatsappLink: 'Chat with a client advisor on WhatsApp',
    delivery: { name: 'Delivery and returns', text: `Free delivery on orders of ${f.freeDeliveryFrom} or more. Free returns within ${f.returnDays}\u00a0days, with doorstep pickup.` },
    alterations: { name: 'Alterations', text: `Complimentary sleeve and hem alterations within ${f.alterationDays}\u00a0days.` },
    repairs: { name: 'Repairs', text: 'For everything we make, for as long as you own it.' },
  }
}

export const services = servicesWith(startingFacts)
