/**
 * The office reads facts and links in plain words (own-4): under a field whose words hold a fact
 * ({{returnDays}}) or a link ([Orders & returns](/account)), the line "Shown as: …" gives
 * them as customers read them; an address written as a fact names the fact and its value.
 */
import { describe, expect, it } from 'vitest'
import { plainText } from '@/content/text'
import { factOptions, offeredIn, startingFacts } from '@/lib/site/facts'
import { addressReading, onTheShop, readsDifferently, shopReading } from '@/ui/admin/FactsMenu/reading'

const facts = factOptions(startingFacts)

describe('words that hold a fact or a link', () => {
  it('reads plain words as typed, with no line under them', () => {
    expect(readsDifferently('Free returns, always.')).toBe(false)
    expect(shopReading('Free returns, always.', startingFacts)).toBeNull()
    expect(onTheShop('Free returns, always.', startingFacts)).toBeNull()
    expect(onTheShop('', startingFacts)).toBeNull()
  })

  it('fills the facts in, with no braces or code names left', () => {
    const line = onTheShop('About {{name}}', startingFacts)
    expect(line).toBe(`Shown as: About ${startingFacts.name}`)
    const season = onTheShop('Our {{season}} shirts are made in India.', startingFacts)
    expect(season).toBe(`Shown as: Our ${startingFacts.season} shirts are made in India.`)
    expect(season).not.toMatch(/\{\{|\}\}|season/)
  })

  it('gives a link as its words, without the address or the brackets', () => {
    expect(onTheShop('Sign in and open [Orders & returns](/account).', startingFacts)).toBe('Shown as: Sign in and open Orders & returns.')
    expect(onTheShop('Read about [Madras](https://en.wikipedia.org/wiki/Madras_(cloth)).', startingFacts)).toBe('Shown as: Read about Madras.')
    // A fact written as a link (the telephone) reads as the number.
    expect(onTheShop('Call us on {{phoneLink}}.', startingFacts)).not.toMatch(/\[|\]\(|tel:/)
  })

  it('keeps the lines, as the shop does', () => {
    expect(onTheShop('Call {{phoneLink}}\nor write to  [us](/help/contact)\r\n\r\nWe reply within a day', startingFacts)).toBe(`Shown as: Call ${plainText(startingFacts.phoneLink)}\nor write to us\n\nWe reply within a day`)
  })

  it('in longer words, gives only the sentences that hold a fact or a link, marking what is left out', () => {
    const text = 'Every shirt is cut by hand. Free returns within {{returnDays}} days. We press it before it leaves.'
    expect(shopReading(text, startingFacts)).toBe(`… Free returns within ${startingFacts.returnDays} days. …`)
    expect(shopReading('Free returns within {{returnDays}} days. We press it.', startingFacts)).toBe(`Free returns within ${startingFacts.returnDays} days. …`)
  })

  it('leaves out what the shop leaves out while it does not offer it, and says where nothing is left', () => {
    const own = { pickup: false, whatsapp: true }
    // The words the shop is described with in search results, for a shop whose customers send their returns themselves.
    const text = 'Shirts for men. {{returnsPhrase}}, with doorstep pickup.'
    expect(onTheShop(text, startingFacts)).toMatch(/with doorstep pickup\.$/)
    expect(onTheShop(text, startingFacts, own)).toMatch(/ \d+ days\.$/)
    expect(onTheShop('Free delivery. Choose a pickup date from {{pickupDates}}. Order today.', startingFacts, own)).toBe('Shown as: Free delivery. Order today.')
    // Also where it holds no fact at all.
    expect(onTheShop('Returns are easy. We offer doorstep pickup across India.', startingFacts, own)).toBe('Shown as: Returns are easy.')
    expect(onTheShop('Doorstep pickup', startingFacts, own)).toBe('Not shown in the shop at present, as it describes a service that is not offered.')
    expect(onTheShop('Chat with us on WhatsApp', startingFacts, { pickup: true, whatsapp: false })).toBe('Not shown in the shop at present, as it describes a service that is not offered.')
    expect(onTheShop('Doorstep pickup', startingFacts)).toBeNull()
  })

  it('knows what the shop offers from the facts of its editor', () => {
    expect(offeredIn(facts)).toEqual({ pickup: true, whatsapp: true })
    expect(offeredIn(factOptions(startingFacts, { pickupOn: false, whatsappOn: false }))).toEqual({ pickup: false, whatsapp: false })
  })

  it('keeps the line short', () => {
    const long = `${'A very long sentence about cloth and thread '.repeat(10)}with {{season}} in it.`
    const reading = shopReading(long, startingFacts, undefined, 80)!
    expect(reading.length).toBeLessThanOrEqual(80)
    expect(reading.endsWith('…')).toBe(true)
  })
})

describe('an address written as a fact', () => {
  it('names the fact and what it is now, not its code name', () => {
    const line = addressReading('{{whatsappHref}}', facts)
    expect(line).toBe(`WhatsApp link address: ${startingFacts.whatsappHref}`)
    expect(line).not.toContain('{{')
    expect(line).not.toContain('Href')
  })

  it('fills in an address that holds a fact among other words', () => {
    expect(addressReading('{{whatsappHref}}?text=Hello', facts)).toBe(`Shown as: ${startingFacts.whatsappHref}?text=Hello`)
  })

  it('says nothing under an ordinary address', () => {
    expect(addressReading('/help/returns', facts)).toBeNull()
    expect(addressReading('https://example.com', facts)).toBeNull()
  })
})
