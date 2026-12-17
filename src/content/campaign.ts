/**
 * The starting content of the home pages (the office's Site, Home pages edits the live ones, stored
 * as the documents home.women, home.men and home.bands): for each side the photograph, the season's
 * headline and paragraph, the look shown in the photograph, the photograph beside "Shop by
 * category" and the words search engines show; and Our services, the band both pages share. Words
 * follow the Home (women) and MHome (men) boards; prices, counts and sizes come from the catalogue
 * when the page is built. "Wording for one side" follows spec/SIDES.md §5 (with both sides open the
 * page reads as the boards). monocuff has no gifting season, no atelier and no fittings,
 * alterations or repairs (MONOCUFF.md §8): the gifting band, the atelier band and those rows of Our
 * services are gone.
 */

import images from '@/data/images.json'
import { ILLUSTRATION_NOTE, isIllustration } from '@/lib/images'
import { startingFacts, type FactValues } from '@/lib/site/facts'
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
  }
  return { women: shirts, men: shirts }
}

export const campaigns: Record<Side, Campaign> = campaignsWith(startingFacts)

/**
 * The services band at the foot of both home pages (Our services), with each fact's value from
 * `f`. The days stay with their number on a no-break space, as the band has always set them.
 * Delivery is free from the free-delivery threshold (MONOCUFF.md §5): the amount is stated in the
 * delivery row, in the shop face, never in the sentence, which is set in the house face.
 */
export function servicesWith(f: FactValues) {
  return {
    title: 'Our services',
    sentence: 'If you are between two sizes, ask us before you order and we will help you choose.',
    whatsappLink: 'Chat with us on WhatsApp',
    delivery: { name: 'Delivery and returns', text: `${f.freeDeliveryPromise}. Free returns within ${f.returnDays}\u00a0days, with doorstep pickup.` },
  }
}

export const services = servicesWith(startingFacts)
