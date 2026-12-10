import { describe, expect, it } from 'vitest'
import { contentPagesWith } from '@/content'
import { journalStoriesWith } from '@/content/journal'
import { pageFor, pageStrings, pageWithoutClosedSide, plainText, storyFor, storyStrings, storyWithoutClosedSide, type ClosedSide } from '@/content/text'
import type { ContentPage, JournalStory, Side } from '@/content/types'
import { factValues, resolveFacts } from '@/lib/site/facts'
import { fabricWording } from '@/lib/site/catalogue'
import type { HomeBandsDocument, HomeDocument } from '@/lib/site/content'
import { storeWording, type SiteSettings } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { isStorySideOpen, linkIsOpen, oneSide, otherSide, scopeForState, type ShopState } from '@/lib/sides'
import { FABRICS, PRODUCTS } from '@/server/data/catalogue'
import { startingDocument } from '@/server/site/starting-content'

/*
 * The starting content in each of the three states (spec/SIDES.md §12.4, §23.1): every written page
 * and journal story, the open side's home page and the shared bands, the store's words and the
 * fabrics, resolved as the shop shows them (facts filled in with the sides open, "Show this when
 * the shop sells" and "Wording for one side" applied, the closed side's products, photographs and
 * links taken out, src/server/site/index.ts). With one side open, nothing a customer can read or hear
 * names the other side, and nothing pairs the two.
 */

/** Words that name the men's side, or a man (§23.1). */
const MEN_WORDS = /\b(men|men['’]s|man|menswear|his)\b/i
/** Words that name the women's side, or a woman (§23.1). */
const WOMEN_WORDS = /\b(women|women['’]s|woman|womenswear|her|heel)\b/i
const PAIRED = /women and men|women['’]s and men['’]s|women or men/i

const closedWords: Record<Side, RegExp> = { men: MEN_WORDS, women: WOMEN_WORDS }

/**
 * The store's own words for one side, as an owner writes them in Settings, Store details ("While the
 * shop sells one side"). monocuff's starting words are for men's shirts and store.ts keeps no
 * version for one side, so the women-only state reads these.
 */
const WOMEN_ONLY_WORDS = {
  description: { women: 'Coats made in Portugal and finished by hand, with knitwear from Italy. Free delivery and returns across India.' },
  titleLine: { women: 'coats, knitwear and silk' },
}

function settingsIn(state: ShopState): SiteSettings {
  const store = { ...startingSettings.store, oneSide: WOMEN_ONLY_WORDS }
  return { ...startingSettings, store, sides: { women: state !== 'men', men: state !== 'women' } }
}

/** What a side that is off hides (src/server/site/index.ts `closedSideOf`), from the seeded catalogue. */
function closedSideOf(closed: Side, stories: readonly JournalStory[]): ClosedSide {
  const hiddenProducts = PRODUCTS.filter((p) => p.side === closed)
  const products = new Set(hiddenProducts.map((p) => p.slug))
  const photographs = new Set(hiddenProducts.flatMap((p) => p.images.map((i) => i.src)))
  const hiddenStories = new Set(stories.filter((s) => s.side === closed).map((s) => s.slug))
  const fabricSides = new Map<string, Set<string>>()
  for (const p of PRODUCTS) if (p.fabric) fabricSides.set(p.fabric, (fabricSides.get(p.fabric) ?? new Set()).add(p.side))
  const hiddenFabrics = new Set([...fabricSides].filter(([, sides]) => sides.size === 1 && sides.has(closed)).map(([slug]) => slug))
  const scope = scopeForState(otherSide(closed))
  return {
    products,
    photographs,
    linkIsOpen: (href) => {
      const [first, second] = href.split(/[?#]/)[0]!.split('/').filter(Boolean)
      if (first === 'products' && second) return !products.has(second)
      if (first === 'journal' && second) return !hiddenStories.has(second)
      if (first === 'fabrics' && second) return !hiddenFabrics.has(second)
      return linkIsOpen(href, scope)
    },
  }
}

/** A copy without its one-side versions (already applied), so only what shows is read. */
function withoutVersions<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, v) => (/OneSide$|^oneSide$/.test(key) ? undefined : v))) as T
}

interface Shown {
  pages: ContentPage[]
  stories: JournalStory[]
  /** Everything else a customer reads: the home page, the bands, the store's words, the fabrics. */
  other: { where: string; text: string }[]
}

/** The shop's words in a state, as it shows them. */
function shownIn(state: ShopState): Shown {
  const settings = settingsIn(state)
  const facts = factValues(settings)
  const scope = scopeForState(state)
  const allStories = journalStoriesWith(facts)
  const closed = scope.closed ? closedSideOf(scope.closed, allStories) : null
  const pages = contentPagesWith(facts).map((page) => {
    const shown = pageFor(page, state)
    return withoutVersions(closed ? pageWithoutClosedSide(shown, closed) : shown)
  })
  const stories = allStories
    .filter((story) => isStorySideOpen(story.side, scope))
    .map((story) => {
      const shown = storyFor(story, state)
      return withoutVersions(closed ? storyWithoutClosedSide(shown, closed) : shown)
    })
  const other: Shown['other'] = []
  for (const side of scope.open) {
    const home = resolveFacts(startingDocument(side === 'women' ? 'home.women' : 'home.men'), facts) as HomeDocument
    const intro = oneSide(home.intro, home.introOneSide as { women?: string; men?: string } | undefined, state)
    const secondary = oneSide(home.secondary, home.secondaryOneSide as { women?: typeof home.secondary; men?: typeof home.secondary } | undefined, state)
    other.push(
      { where: `${side} home, photograph`, text: home.hero.alt },
      { where: `${side} home, phone photograph`, text: home.phoneHero.alt },
      { where: `${side} home, line under the photograph`, text: home.heroTitle },
      { where: `${side} home, headline`, text: home.headline.text },
      { where: `${side} home, paragraph`, text: plainText(intro) },
      { where: `${side} home, button`, text: home.primary.label },
      { where: `${side} home, second link`, text: secondary.label },
    )
  }
  const bands = resolveFacts(startingDocument('home.bands'), facts) as HomeBandsDocument
  other.push(
    { where: 'atelier band, photograph', text: bands.atelier.image.alt },
    { where: 'atelier band, words', text: [bands.atelier.caption, bands.atelier.title, bands.atelier.intro, bands.atelier.services, ...bands.atelier.details.flatMap((d) => [d.term, d.text])].join(' ') },
    { where: 'gifting band', text: [bands.gifting.title, bands.gifting.line ?? '', bands.gifting.categoryLabel, bands.gifting.note].join(' ') },
  )
  const words = storeWording(settings)
  other.push({ where: 'store description', text: words.description }, { where: 'default title', text: words.title })
  // The fabrics shown in this state (a fabric only the closed side's pieces use is hidden, §9).
  for (const fabric of FABRICS) {
    const sides = new Set(PRODUCTS.filter((p) => p.fabric === fabric.slug).map((p) => p.side))
    const hidden = scope.closed !== null && sides.size === 1 && sides.has(scope.closed)
    if (hidden) continue
    const worded = fabricWording({ ...fabric, oneSide: 'oneSide' in fabric ? fabric.oneSide : undefined }, state)
    other.push({ where: `fabric ${fabric.name}`, text: `${worded.name} ${worded.usedFor} ${worded.description}` })
  }
  return { pages, stories, other }
}

/** Every string a customer reads or hears on the shop in a state, with where it is. */
function corpus(shown: Shown): { where: string; text: string }[] {
  return [
    ...shown.pages.flatMap((page) => pageStrings(page).map((text) => ({ where: page.href, text: plainText(text) }))),
    ...shown.stories.flatMap((story) => storyStrings(story).map((text) => ({ where: story.href, text: plainText(text) }))),
    ...shown.other,
  ]
}

const states = { both: shownIn('both'), women: shownIn('women'), men: shownIn('men') }

describe('the starting content with one side open (§12.4, §23.1)', () => {
  for (const state of ['women', 'men'] as const) {
    const closed = otherSide(state)
    it(`never names the ${closed}’s side, or a ${closed === 'men' ? 'man' : 'woman'}, while the shop sells ${state} only`, () => {
      const hits = corpus(states[state]).filter(({ text }) => closedWords[closed].test(text))
      expect(hits.map(({ where, text }) => `${where}: ${text.match(closedWords[closed])?.[0]} in “${text.slice(0, 120)}”`)).toEqual([])
    })

    it(`never pairs the two sides while the shop sells ${state} only`, () => {
      const hits = corpus(states[state]).filter(({ text }) => PAIRED.test(text))
      expect(hits.map(({ where, text }) => `${where}: ${text.slice(0, 120)}`)).toEqual([])
    })
  }

  it('pairs the sides only while both are open, where the starting content says so', () => {
    expect(corpus(states.both).some(({ text }) => PAIRED.test(text))).toBe(true)
    // The checks above read real words: with both open, each side is named many times.
    expect(corpus(states.both).filter(({ text }) => MEN_WORDS.test(text)).length).toBeGreaterThan(5)
    expect(corpus(states.both).filter(({ text }) => WOMEN_WORDS.test(text)).length).toBeGreaterThan(5)
    expect(corpus(states.women).length).toBeGreaterThan(500)
  })

  it('describes the tailor in the atelier band without a pronoun, in every state', () => {
    for (const state of ['both', 'women', 'men'] as const) {
      const alt = states[state].other.find((o) => o.where === 'atelier band, photograph')!.text
      expect(alt).toBe('A tailor threads a needle at a work table, a tape measure around the neck')
      expect(alt).not.toMatch(/\b(her|his)\b/i)
    }
  })

  it('keeps every section a sentence leans on in “Why we still cut one layer at a time” with Men only', () => {
    const story = states.men.stories.find((s) => s.slug === 'why-we-cut-one-layer-at-a-time')!
    const text = storyStrings(story).join(' ')
    expect(text).not.toMatch(/three reasons/i)
    expect(text).not.toMatch(/On a check/)
    expect(text).toMatch(/The reason is in the cloth itself\./)
    // The hidden sections are gone, and nothing is left to shop in it.
    expect(text).not.toMatch(/Checks that meet|Silk on the bias/)
    expect(story.productSlugs).toEqual([])
  })

  it('leaves the closed side’s stories off the journal, and keeps the stories for both', () => {
    const slugs = (state: ShopState) => states[state].stories.map((s) => s.slug)
    expect(slugs('both')).toContain('making-the-reading-coat')
    expect(slugs('women')).not.toContain('making-the-reading-coat')
    expect(slugs('men')).toContain('making-the-reading-coat')
    expect(slugs('men')).not.toContain('packing-for-a-winter-city-break')
    for (const state of ['women', 'men'] as const) expect(slugs(state)).toEqual(expect.arrayContaining(['wool-that-lasts', 'what-happens-at-a-fitting', 'why-we-cut-one-layer-at-a-time']))
  })

  it('takes a hidden piece’s photographs and product sections out of the stories for both, and its links leave their words', () => {
    const wool = states.women.stories.find((s) => s.slug === 'wool-that-lasts')!
    const srcs = wool.blocks.flatMap((b) => (b.type === 'image' ? [b.src] : b.type === 'gallery' ? b.images.map((i) => i.src) : []))
    expect(srcs.some((src) => src.includes('/reading-coat/'))).toBe(false)
    const fitting = states.men.stories.find((s) => s.slug === 'what-happens-at-a-fitting')!
    const fittingSrcs = fitting.blocks.flatMap((b) => (b.type === 'image' ? [b.src] : b.type === 'gallery' ? b.images.map((i) => i.src) : []))
    expect(fittingSrcs.some((src) => src.includes('/ink-coat/'))).toBe(false)
    expect(fitting.productSlugs).toEqual(['the-reading-coat'])
    for (const state of ['women', 'men'] as const) {
      const closed = otherSide(state)
      const hidden = new Set(PRODUCTS.filter((p) => p.side === closed).map((p) => `/products/${p.slug}`))
      for (const item of [...states[state].pages, ...states[state].stories]) {
        const strings = 'section' in item ? pageStrings(item as ContentPage) : storyStrings(item as JournalStory)
        const links = strings.flatMap((s) => [...s.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!))
        for (const href of links) {
          expect(hidden.has(href.split(/[?#]/)[0]!), `${item.href} links to ${href}`).toBe(false)
          expect(href.startsWith(`/${closed}`), `${item.href} links to ${href}`).toBe(false)
        }
      }
    }
  })

  it('gives the default title and the store’s description their one-side words', () => {
    const titleOf = (state: ShopState) => states[state].other.find((o) => o.where === 'default title')!.text
    expect(titleOf('both')).toBe('monocuff: men’s shirts')
    expect(titleOf('men')).toBe('monocuff: men’s shirts')
    expect(titleOf('women')).toBe('monocuff: coats, knitwear and silk')
    const descriptionOf = (state: ShopState) => states[state].other.find((o) => o.where === 'store description')!.text
    expect(descriptionOf('both')).toBe(startingSettings.store.description)
    expect(descriptionOf('women')).toBe(WOMEN_ONLY_WORDS.description.women)
    expect(descriptionOf('men')).toBe(descriptionOf('both'))
  })

  it('hides the fabrics only the closed side uses, and keeps Irish linen in every state', () => {
    const names = (state: ShopState) => states[state].other.filter((o) => o.where.startsWith('fabric ')).map((o) => o.where.slice('fabric '.length))
    expect(names('both')).toEqual(['Double-faced wool', 'Loden', 'Lambswool', 'Irish linen', 'Washed silk'])
    expect(names('women')).toEqual(['Double-faced wool', 'Irish linen', 'Washed silk'])
    expect(names('men')).toEqual(['Loden', 'Lambswool', 'Irish linen'])
    expect(states.men.other.find((o) => o.where === 'fabric Irish linen')!.text).toMatch(/ Shirts /)
  })
})
