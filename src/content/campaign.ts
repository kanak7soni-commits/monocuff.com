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
  /** Gift pieces for the gifting band, in order: the band shows the first two on sale, the first across two columns. */
  gifts: string[]
}

const credit = (src: string) => (images as Record<string, { credit?: string }>)[src]?.credit

/** "Photograph by cottonbro studio." for a credited photographer; nothing for generic stock. */
export function photoCredit(src: string): string | null {
  const name = credit(src)
  return name && !/pexels/i.test(name) && name !== store.name ? `Photograph by ${name}.` : null
}

/** Each side's campaign, with each fact's value from `f` (src/lib/site/facts.ts). */
export function campaignsWith(f: FactValues): Record<Side, Campaign> {
  return {
    women: {
      title: 'Women’s clothing',
      description:
        'Coats for winter and travel, made in Portugal and finished by hand, with knitwear and silk. Complimentary delivery and returns across India.',
      hero: {
        src: '/images/editorial/women-hero-fog.jpg',
        alt: 'A woman in a long black wool coat over a black roll-neck stands in fog among dried hogweed stems on a pale studio floor',
        position: '50% 100%',
      },
      phoneHero: {
        src: '/images/editorial/women-hero-fog.jpg',
        alt: 'A woman in a long black wool coat over a black roll-neck stands in fog among dried hogweed stems on a pale studio floor',
        position: '50% 60%',
      },
      heroTitle: 'The Ink Coat in double-faced wool.',
      look: ['the-ink-coat', 'the-roll-neck'],
      headline: { text: 'Coats for winter and travel', chalk: 'travel' },
      intro: `Our ${f.season} coats range from showerproof cotton trenches for milder cities to double-faced wool and loden for a Delhi December or a winter abroad. Each one is made in Portugal, with its seams, buttons and hems finished by hand.`,
      // With Women only, loden (a fabric only men's pieces use) leaves the paragraph (SIDES.md §5).
      introOneSide: {
        women: `Our ${f.season} coats range from showerproof cotton trenches for milder cities to double-faced wool for a Delhi December or a winter abroad. Each one is made in Portugal, with its seams, buttons and hems finished by hand.`,
      },
      primary: { label: 'Shop women’s coats', href: '/women/coats-jackets' },
      secondary: { label: 'How a coat is finished', href: '/journal/making-the-reading-coat' },
      // With Women only, the men's story gives way to one written for both (SIDES.md §5).
      secondaryOneSide: { women: { label: 'How a coat is cut', href: '/journal/why-we-cut-one-layer-at-a-time' } },
      categoryFeature: { slug: 'the-ecru-trench', position: '50% 70%' },
      // The band shows the first two on sale: the gloves and the Merino Crew, or with Women only the gloves and the Roll-neck (SIDES.md §5.1).
      gifts: ['the-driving-gloves', 'the-merino-crew', 'the-roll-neck'],
    },
    men: {
      title: 'Men’s clothing',
      description:
        'Loden and wool coats for men, made in Portugal and finished by hand, with knitwear from Italy and Scotland. Complimentary delivery and returns across India.',
      hero: {
        src: '/images/editorial/reading-coat-wide.jpg',
        alt: 'A man in a long loden overcoat sits on a rock among dried grasses and branches, in front of a rust-coloured wall',
        position: '50% 55%',
      },
      phoneHero: {
        src: '/images/products/reading-coat/7-arms-folded.jpg',
        alt: 'A man in a long loden overcoat with his arms crossed, against an amber wall',
        position: '50% 32%',
      },
      heroTitle: 'The Reading Coat in loden wool.',
      look: ['the-reading-coat'],
      headline: { text: 'The loden coat', chalk: 'loden' },
      intro:
        'Loden is a dense, felted wool from Tyrol, in Austria, that keeps off wind and light rain. The Reading Coat is cut long and relaxed, to wear over a jacket.',
      primary: { label: 'Shop men’s coats', href: '/men/coats-jackets' },
      secondary: { label: 'Read how the Reading Coat is made', href: '/journal/making-the-reading-coat' },
      categoryFeature: { slug: 'the-moss-crew', position: '50% 30%' },
      gifts: ['the-driving-gloves', 'the-merino-crew'],
    },
  }
}

export const campaigns: Record<Side, Campaign> = campaignsWith(startingFacts)

/** The announcement's first sentence (src/theme/store.ts): "Order by Tuesday 3 November for delivery before Diwali." */
export function firstSentence(text: string): string {
  return `${text.split('. ')[0]?.replace(/\.$/, '')}.`
}

/**
 * The gifting band on both home pages and its row under "Shop by category": the season's gifts,
 * then the gift card. Its first line starts as the announcement's first sentence.
 */
export const gifting = {
  /** Whether the band (and its row under Shop by category) shows, on both home pages. */
  on: true,
  title: 'Diwali gifts',
  /** The band's first line, under its title. */
  line: firstSentence(store.announcement.text),
  /** The row in the category index that leads to the band. */
  categoryLabel: 'Diwali gifts & gift cards',
  note: 'Gift wrapping and a handwritten card are complimentary. We never include prices in a gift parcel.',
}

/** The atelier band, the same on both sides, with each fact's value from `f`. */
export function atelierWith(f: FactValues) {
  return {
    image: {
      src: '/images/editorial/atelier-threading.jpg',
      // No pronoun for the tailor (spec/SIDES.md §3, §12.4), as the fitting story describes the same photograph.
      alt: 'A tailor threads a needle at a work table, a tape measure around the neck',
    },
    caption: 'Threading a needle for a hand-felled hem.',
    title: 'Finished by hand',
    intro:
      'Every coat is cut and sewn by a family workshop in Guimarães, Portugal, that we have worked with since 2014. Three details on each one are finished by hand.',
    details: [
      { term: 'Bound seams', text: 'Inside seams are bound in cotton tape, so the coat is as neat inside as out.' },
      { term: 'Shanked buttons', text: 'Horn buttons sewn on a thread shank, so they sit neatly on thick wool.' },
      { term: 'Hand-felled hems', text: 'Turned and stitched by hand, invisible from the outside.' },
    ],
    services: `Fittings, alterations and repairs take place at our atelier in ${f.atelierArea}. Clients in other cities can book a fitting by video.`,
  }
}

export const atelier = atelierWith(startingFacts)

/**
 * The services band at the foot of both home pages (Our services), with each fact's value from
 * `f`. The days stay with their number, and "it" with "wear", on a no-break space, as the band has
 * always set them.
 */
export function servicesWith(f: FactValues) {
  return {
    title: 'Our services',
    sentence: `Delivery and returns are complimentary across India, as are sleeve and hem alterations within ${f.alterationDays}\u00a0days. We repair what we make for as long as you wear\u00a0it.`,
    fittingLink: 'Book a fitting',
    whatsappLink: 'Chat with a client advisor on WhatsApp',
    delivery: { name: 'Delivery and returns', text: `Complimentary across India. Free returns within ${f.returnDays}\u00a0days, with doorstep pickup.` },
    alterations: { name: 'Alterations', text: `Complimentary sleeve and hem alterations within ${f.alterationDays}\u00a0days.` },
    repairs: { name: 'Repairs', text: 'For everything we make, for as long as you own it.' },
  }
}

export const services = servicesWith(startingFacts)
