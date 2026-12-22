/**
 * The starting content of the home page (the office's Site, Home page edits the live one, stored as
 * the document home.men; home.women is a dormant copy), in the order of the brand's mocks
 * (design/brand/mock-desktop.png, mock-phone.png) and DESIGN.md §7: the photograph beside the headline,
 * with the label above it, a short paragraph and two links; New in beside them; the photograph beside
 * Shop by category; the featured fabric; the quality band's three reasons to choose the store; the
 * services band (delivery, returns and size assistance, worded by the facts so they read right at ₹0);
 * and the words search engines show. The words follow design/brand/voice.md, which holds the approved
 * lines. Prices, counts and sizes come from the catalogue when the page is built. Stitchford has no
 * gifting season, no atelier and no fittings, alterations or repairs (STITCHFORD.md §8): no band offers
 * them.
 *
 * The photograph beside the headline is a stand-in until the shop has photographs of its own
 * (STITCHFORD.md §2.7; scripts/images/manifest.json), one photograph cropped two ways: whole at 4 : 5
 * from 768 px, and from its top edge on phones. The shop does not sell the shirt in it, so its caption
 * says what the photograph shows and names no product; the page ends the caption with the photographer's
 * credit (`photoCredit`). Staff can change the photograph in the office.
 */

import { startingFacts, type FactValues } from '@/lib/site/facts'
import type { Side } from '@/theme/store'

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
  /** The browser tab's and search results' title, before " | Stitchford": "Men’s shirts". */
  title: string
  /** The side's home page in search results and link previews (at most 160 characters). */
  description: string
  /** The photograph beside the headline from 768 px (4 : 5). */
  hero: CampaignImage
  /** The phone's photograph (about 1 : 1.08), when a different frame suits a narrow screen; the first one's description serves both. */
  phoneHero: Omit<CampaignImage, 'alt'>
  /** The caption under the photograph, what it shows: "A dark green shirt, worn untucked with jeans." The page adds the model's height and size, from the first piece of the look, and the photographer's credit. */
  heroTitle: string
  /** Catalogue slugs of the pieces worn in the photograph, in order; empty when it shows none of ours. */
  look: string[]
  /** The label above the headline (the neck label, DESIGN.md §7): one short fact. */
  label: string
  /** The headline, and the one word in it that is underlined (with the running stitch). */
  headline: { text: string; chalk: string }
  intro: string
  /** The paragraph while the shop sells this side only (spec/SIDES.md §5): left out, the paragraph stands. */
  introOneSide?: { women?: string; men?: string }
  /** The one filled button, a full-scope link. */
  primary: CampaignLink
  /** The link beside the button. */
  secondary: CampaignLink
  /** The second link while the shop sells this side only (spec/SIDES.md §5). */
  secondaryOneSide?: { women?: CampaignLink; men?: CampaignLink }
  /** The product photographed beside "Shop by category". */
  categoryFeature: { slug: string; position?: string }
  /** The featured fabric (a fabric's address). */
  fabric: string
}

/** The end of a built-in picture's caption (src/lib/images.ts): the photographer, or that it is an illustration. */
export { photoCredit } from '@/lib/images'

/**
 * Each side's campaign, with each fact's value from `f` (src/lib/site/facts.ts). The shop sells
 * men's clothing only (STITCHFORD.md §3): the women's campaign is a dormant copy of the men's, kept so a
 * stored document still parses, with no women's photograph or words.
 */
export function campaignsWith(f: FactValues): Record<Side, Campaign> {
  // On phones the frame is a little taller than it is wide (home.module.css), so the crop starts at the
  // photograph's top edge and shows the shirt from its collar to its hem.
  const photograph = {
    src: '/images/editorial/man-in-a-dark-green-shirt.jpg',
    alt: 'A bearded man in a dark green shirt with white buttons and pale blue jeans, sitting on a black chair with one arm resting on its back, against a pale grey wall',
  }
  const shirts: Campaign = {
    title: 'Men’s shirts',
    description: `Shop men’s shirts in Oxford cotton, linen, poplin, denim and chambray, made in India in sizes S to 3XL. Free returns within ${f.returnDays} days, with doorstep pickup.`,
    hero: { ...photograph, position: '50% 50%' },
    phoneHero: { src: photograph.src, position: '50% 0%' },
    heroTitle: 'A dark green shirt, worn untucked with jeans.',
    look: [],
    label: 'Made in India',
    headline: { text: 'Shirts for every occasion', chalk: 'every' },
    intro:
      'Crisp poplin for the office, breathable linen for warm days and relaxed Cuban collars for the weekend. Made in India, in sizes S to 3XL.',
    primary: { label: 'Shop new arrivals', href: '/men/new-in' },
    secondary: { label: 'Size guide', href: '/help/size-guide' },
    categoryFeature: { slug: 'the-linen-shirt', position: '50% 30%' },
    fabric: 'oxford-cotton',
  }
  return { women: shirts, men: shirts }
}

export const campaigns: Record<Side, Campaign> = campaignsWith(startingFacts)

/**
 * The quality band (DESIGN.md §7's making band, `making` in the stored document): three reasons to
 * choose the store, each true of the whole catalogue whatever the product (its fabrics, its size
 * charts, the details every product page lists). The brand package's facts (two-ply yarn, single-needle
 * side seams, the green-thread cuff button) wait for the owner to confirm them (DESIGN.md §16,
 * STITCHFORD.md §2.6), so none is stated. Its words hold no facts.
 */
export const MAKING_BAND = {
  title: 'Why choose Stitchford',
  facts: [
    { title: 'Comfortable fabrics', text: 'Breathable cotton and cotton-linen, chosen for the Indian climate.' },
    { title: 'Consistent sizing', text: 'Sizes S to 3XL, with garment measurements on every product page.' },
    { title: 'Made in India', text: 'Fabric, care and origin details are listed for every product.' },
  ],
}

/**
 * The services band, near the foot of the home page, with each fact's value from `f`: delivery and
 * returns as the settings have them, each opening its help page, and size assistance with the
 * WhatsApp link.
 * {{deliveryCharges}} words the delivery rule itself ("free on every order" once the fee or the
 * threshold is ₹0, STITCHFORD.md §5), so the row never reads "orders of ₹0 or more". The days stay with
 * their number on a no-break space, as the band has always set them.
 */
export function servicesWith(f: FactValues) {
  return {
    title: 'Shop with confidence',
    rows: [
      { name: 'Delivery', text: `Standard delivery is ${f.deliveryCharges}. Orders are dispatched on the next working day.`, href: '/help/delivery' },
      { name: 'Returns and exchanges', text: `Free returns and size exchanges within ${f.returnDays}\u00a0days of delivery, with doorstep pickup.`, href: '/help/returns' },
    ],
    assistance: { shown: true, text: 'Unsure of your size? Our customer care team will help you choose.', whatsappLink: 'Chat with us on WhatsApp' },
  }
}

export const services = servicesWith(startingFacts)
