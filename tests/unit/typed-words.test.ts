import { describe, expect, it } from 'vitest'
import { withLinks } from '@/lib/email-html'
import { holdsLink, inMessage, oneLine } from '@/lib/typed-words'

/* What somebody types on one line, a name or a line of an address, and how messages repeat it (src/lib/typed-words.ts). */

describe('words typed on one line', () => {
  it('hold no line break, tab or unseen character', () => {
    expect(oneLine('  Flat 402,\n\n Sea\u00a0Breeze\tApartments ')).toBe('Flat 402, Sea Breeze Apartments')
    expect(oneLine('Ana\u200bnya\u202e Rao\ufeff')).toBe('Ananya Rao')
    // The joiners of Indian scripts are part of the spelling.
    expect(oneLine('शक्\u200dति र\u200cमेश')).toBe('शक्\u200dति र\u200cमेश')
  })

  it('are refused with a web or email address, and never for how addresses are written', () => {
    for (const link of ['https://refunds.example/claim', 'HTTP://x.in', 'www.refunds.example', 'Visit www.x.in today', 'claim@refunds.example', 'a.b@c.co.in']) expect(holdsLink(link), link).toBe(true)
    for (const plain of [
      'R. Venkatesh',
      'K.S.Ravikumar',
      'Rahul S/o Mohan Lal',
      'Rao & Sons (Exports) Pvt. Ltd.',
      'H.No.12/3-A, 2nd floor.in front of temple',
      'Opp.Link Road, Nr.Shop No.5',
      'Nr.Com.Tax office',
      'Shop 4 @ Market Yard',
      'B-12: Block C',
      'Plot 12.5, Sector 7',
      'Wwf Bhawan',
      'गली नं. 4, गांधी नगर',
    ])
      expect(holdsLink(plain), plain).toBe(false)
  })

  it('are repeated in a message so that no mail program makes a link of them', () => {
    expect(inMessage('stitchford-refunds.com')).toBe('stitchford-refunds. com')
    expect(inMessage('Opp.Link Road, 2nd floor.in front of temple')).toBe('Opp. Link Road, 2nd floor. in front of temple')
    expect(inMessage('K.S.Ravikumar')).toBe('K. S. Ravikumar')
    for (const same of ['Plot 12.5, H.No.12/3', 'Flat 402, Sea Breeze Apartments, Turner Road, Mumbai, Maharashtra 400050', 'R. Venkatesh']) expect(inMessage(same)).toBe(same === 'Plot 12.5, H.No.12/3' ? 'Plot 12.5, H. No.12/3' : same)
    expect(withLinks(inMessage('Rao x.example/offer'), '')).not.toContain('<a')
  })
})
