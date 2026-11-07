/**
 * The office reads facts and links in plain words (own-4): under a field whose words hold a fact
 * ({{alterationDays}}) or a link ([Orders & returns](/account)), the line "On the shop: …" gives
 * them as customers read them; an address written as a fact names the fact and its value.
 */
import { describe, expect, it } from 'vitest'
import { factOptions, startingFacts } from '@/lib/site/facts'
import { addressReading, onTheShop, readsDifferently, shopReading } from '@/ui/admin/FactsMenu/reading'

const facts = factOptions(startingFacts)

describe('words that hold a fact or a link', () => {
  it('reads plain words as typed, with no line under them', () => {
    expect(readsDifferently('Complimentary alterations, always.')).toBe(false)
    expect(shopReading('Complimentary alterations, always.', startingFacts)).toBeNull()
    expect(onTheShop('Complimentary alterations, always.', startingFacts)).toBeNull()
    expect(onTheShop('', startingFacts)).toBeNull()
  })

  it('fills the facts in, with no braces or code names left', () => {
    const line = onTheShop('About {{name}}', startingFacts)
    expect(line).toBe(`On the shop: About ${startingFacts.name}`)
    const season = onTheShop('Our {{season}} coats are cut in Portugal.', startingFacts)
    expect(season).toBe(`On the shop: Our ${startingFacts.season} coats are cut in Portugal.`)
    expect(season).not.toMatch(/\{\{|\}\}|season/)
  })

  it('gives a link as its words, without the address or the brackets', () => {
    expect(onTheShop('Sign in and open [Orders & returns](/account).', startingFacts)).toBe('On the shop: Sign in and open Orders & returns.')
    // A fact written as a link (the telephone) reads as the number.
    expect(onTheShop('Call us on {{phoneLink}}.', startingFacts)).not.toMatch(/\[|\]\(|tel:/)
  })

  it('in longer words, gives only the sentences that hold a fact or a link, marking what is left out', () => {
    const text = 'Every coat is cut by hand. Free alterations within {{alterationDays}} days. We press it before it leaves.'
    expect(shopReading(text, startingFacts)).toBe(`… Free alterations within ${startingFacts.alterationDays} days. …`)
    expect(shopReading('Free alterations within {{alterationDays}} days. We press it.', startingFacts)).toBe(`Free alterations within ${startingFacts.alterationDays} days. …`)
  })

  it('keeps the line short', () => {
    const long = `${'A very long sentence about cloth and thread '.repeat(10)}with {{season}} in it.`
    const reading = shopReading(long, startingFacts, 80)!
    expect(reading.length).toBeLessThanOrEqual(80)
    expect(reading.endsWith('…')).toBe(true)
  })
})

describe('an address written as a fact', () => {
  it('names the fact and what it is now, not its code name', () => {
    const line = addressReading('{{whatsappHref}}', facts)
    expect(line).toBe(`WhatsApp address: ${startingFacts.whatsappHref}`)
    expect(line).not.toContain('{{')
    expect(line).not.toContain('Href')
  })

  it('fills in an address that holds a fact among other words', () => {
    expect(addressReading('{{whatsappHref}}?text=Hello', facts)).toBe(`On the shop: ${startingFacts.whatsappHref}?text=Hello`)
  })

  it('says nothing under an ordinary address', () => {
    expect(addressReading('/help/returns', facts)).toBeNull()
    expect(addressReading('https://example.com', facts)).toBeNull()
  })
})
