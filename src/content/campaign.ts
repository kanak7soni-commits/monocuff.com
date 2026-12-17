/**
 * The starting content of the home page (the office's Site, Home pages edits the live one, stored as
 * the documents home.men, home.women and home.bands), in the order of the brand's mocks
 * (design/brand/mock-desktop.png, mock-phone.png) and DESIGN.md §7: the picture beside the headline,
 * with its neck label, a short factual paragraph and links; New in beside them; the picture beside
 * Shop by category; the fabric the fabric story tells; the making band's three facts; Our services
 * (delivery, returns and help with size, worded by the facts so they read right at ₹0); and the words
 * search engines show. Prices, counts and sizes come from the catalogue when the page is built.
 * monocuff has no gifting season, no atelier and no fittings, alterations or repairs (MONOCUFF.md §8):
 * no band offers them.
 *
 * The pictures are generated stand-ins until the pictures are drawn and photographed (MONOCUFF.md
 * §2.7, §4.5): the hero shows the Chambray Shirt's cuff where the drawn cuff will go, and the making
 * band leaves its marker paper empty for its drawing.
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
  /** The neck label above the headline: one short fact. */
  label: string
  /** The display headline, with the one word that carries the running stitch. */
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
  /** The fabric the fabric story tells (a fabric's address). */
  fabric: string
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
  // The Chambray Shirt's cuff stands in for the drawn cuff of the brand's hero (design/brand/imagery.md).
  const cuff = '/images/products/the-chambray-shirt/light-blue-cuff.jpg'
  const shirts: Campaign = {
    title: 'Men’s shirts',
    description: `Men’s shirts and nothing else: Oxford, linen, poplin, denim and chambray, in sizes S to 3XL, made in India. Free returns within ${f.returnDays} days.`,
    hero: {
      src: cuff,
      alt: 'The cuff of the Chambray Shirt in light blue, close up, with its single button',
      position: '50% 50%',
    },
    phoneHero: {
      src: cuff,
      alt: 'The cuff of the Chambray Shirt in light blue, close up, with its single button',
      position: '50% 55%',
    },
    heroTitle: 'The Chambray Shirt in light blue, the cuff closed.',
    look: ['the-chambray-shirt'],
    label: 'Made in India',
    headline: { text: 'We only make shirts.', chalk: 'only' },
    intro:
      'Oxford, linen, poplin, denim and chambray, and a Cuban collar for hot days. Six sizes, S to 3XL, each named for the chest it fits, from 38 to 48 inches. Every shirt is made in India.',
    primary: { label: 'Shop Oxford shirts', href: '/men/oxford-shirts' },
    secondary: { label: 'Find your size', href: '/help/size-guide' },
    categoryFeature: { slug: 'the-linen-shirt', position: '50% 30%' },
    fabric: 'oxford-cotton',
  }
  return { women: shirts, men: shirts }
}

export const campaigns: Record<Side, Campaign> = campaignsWith(startingFacts)

/**
 * The making band (DESIGN.md §7): three plain facts about how the shirts are made, each true of the
 * whole catalogue (its compositions, its one size chart, its country of origin). The brand package's
 * facts (two-ply yarn, single-needle side seams, the green-thread cuff button) wait for the owner to
 * confirm them (DESIGN.md §16, MONOCUFF.md §2.6), so none is stated. Its words hold no facts.
 */
export const MAKING_BAND = {
  title: 'How our shirts are made',
  facts: [
    { title: 'Cotton and linen only', text: 'Every shirt is woven cotton, or linen and cotton together. Nothing synthetic.' },
    { title: 'One size chart', text: 'Six sizes, S to 3XL, each named for the chest it fits in inches, and every shirt measured at four points.' },
    { title: 'Made in India', text: 'Every shirt is made in India, and its page gives the month and year it was made.' },
  ],
}

/**
 * Our services, near the foot of both home pages, with each fact's value from `f`: delivery and
 * returns as the settings have them, and help with size. {{deliveryCharges}} words the delivery rule
 * itself ("free on every order" once the fee or the threshold is ₹0, MONOCUFF.md §5), so the row never
 * reads "orders of ₹0 or more". The days stay with their number on a no-break space, as the band has
 * always set them.
 */
export function servicesWith(f: FactValues) {
  return {
    title: 'Delivery and returns',
    sentence: 'If you are between two sizes, ask us before you order and we will help you choose.',
    whatsappLink: 'Chat with us on WhatsApp',
    delivery: { name: 'Delivery', text: `Standard delivery is ${f.deliveryCharges}. Orders leave us on the next working day.` },
    returns: { name: 'Returns and exchanges', text: `Free returns within ${f.returnDays}\u00a0days of delivery, collected from your door. Exchanging for another size is free too.` },
  }
}

export const services = servicesWith(startingFacts)
