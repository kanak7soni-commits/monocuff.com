import { describe, expect, it } from 'vitest'
import { emailHtml, withLinks, type EmailLook } from '@/lib/email-html'

/* Emails as mail programs draw them (src/lib/email-html.ts): the same words as the plain text, safe and readable without pictures. */

const look: EmailLook = {
  storeName: 'Stitchford',
  siteUrl: 'https://www.stitchford.com',
  wordmark: 'stitchford',
  picture: { src: 'https://www.stitchford.com/images/brand/wordmark-email.png', width: 138, height: 24 },
  colours: { ground: '#eef0ee', surface: '#fbfcfb', ink: '#121816', muted: '#48514d', hairline: '#d0d6d2', accent: '#1a6047' },
  footer: ['Stitchford Apparel Private Limited, 14 Mill Road, Mumbai 400013'],
}

const text = [
  'Thank you, Ananya. Your Stitchford order SF-0418 is confirmed and will arrive on Thursday 29 October. The total is ₹778, including ₹79 for delivery.',
  'To track your order, visit https://www.stitchford.com/track. Please have your order number ready.',
  'GST tax invoice SF/2026-27/0418, dated 27 October 2026\nSold by Stitchford Apparel Private Limited. GSTIN 27AAECT4419Q1Z5.\nTotal ₹778.00, GST included.',
  'If you have any questions, please call or WhatsApp us on +91 22 6900 0418 (Monday to Saturday, 10 am to 7 pm IST) or email care@stitchford.com.',
  'Stitchford customer care',
].join('\n\n')

/** The words a reader sees: no tags, no head. */
const seen = (html: string) =>
  html
    .replace(/<head>[\s\S]*?<\/head>/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim()

describe('an email laid out', () => {
  const html = emailHtml({ subject: 'Your order SF-0418 is confirmed', text, look })

  it('says what the plain text says, under the subject, with who sends it below', () => {
    const words = seen(html).replace(/ ([.,)])/g, '$1')
    expect(words).toContain('Your order SF-0418 is confirmed Thank you, Ananya.')
    for (const paragraph of text.split(/\n+/)) expect(words).toContain(paragraph.replace(/\s+/g, ' '))
    expect(words.endsWith('Stitchford Apparel Private Limited, 14 Mill Road, Mumbai 400013')).toBe(true)
  })

  it('links addresses and telephone numbers, without the full stop after them', () => {
    expect(html).toContain('href="https://www.stitchford.com/track"')
    expect(html).toContain('href="mailto:care@stitchford.com"')
    expect(html).toContain('href="tel:+912269000418"')
    expect(withLinks('Visit https://x.in/a?b=1&c=2, or call +91 98200 41873.', 'x')).toBe(
      'Visit <a href="https://x.in/a?b=1&amp;c=2" style="x">https://x.in/a?b=1&amp;c=2</a>, or call <a href="tel:+919820041873" style="x">+91\u00a098200\u00a041873</a>.',
    )
    // An amount or a long number is not a telephone number.
    expect(withLinks('Total ₹1,48,000. AWB 1234567890123.', 'x')).toBe('Total ₹1,48,000. AWB 1234567890123.')
  })

  it('leaves what ends the sentence out of a link: a Hindi full stop, a quotation mark, a bracket opened before it', () => {
    const track = '<a href="https://x.in/track" style="x">https://x.in/track</a>'
    expect(withLinks('अपना ऑर्डर देखें: https://x.in/track।', 'x')).toContain(`: ${track}।`)
    for (const after of ['.', ',', '!', '?', '…', '’', '”', '”.', '’)', ').']) expect(withLinks(`(“Open https://x.in/track${after}`, 'x')).toBe(`(“Open ${track}${after}`)
    // One of the address's own stays.
    expect(withLinks('Read https://x.in/wiki/Madras_(cloth). (Or https://x.in/track)', 'x')).toBe(`Read <a href="https://x.in/wiki/Madras_(cloth)" style="x">https://x.in/wiki/Madras_(cloth)</a>. (Or ${track})`)
    expect(withLinks('Write to “care@x.in”।', 'x')).toContain('href="mailto:care@x.in"')
  })

  it('marks words in Hindi as Hindi, for the voice that reads them', () => {
    expect(withLinks('नमस्ते Ananya, SF-0418 भेज दिया गया है।', 'x')).toBe(
      '<span lang="hi">नमस्ते</span> Ananya, <span style="white-space:nowrap;">SF-0418</span> <span lang="hi">भेज दिया गया है।</span>',
    )
  })

  it('keeps an order number on one line, and sets the invoice’s lines apart', () => {
    expect(html).toContain('<span style="white-space:nowrap;">SF-0418</span>')
    expect(html.match(/GST tax invoice SF\/2026-27\/0418/)).toHaveLength(1)
    expect(html).toMatch(/border-top:1px solid #d0d6d2;border-bottom:1px solid #d0d6d2;"><p style="[^"]*font-weight:600;">GST tax invoice/)
  })

  it('sets the order’s items and amounts in two columns between hairlines, the total in bold and the address across', () => {
    const summary = emailHtml({
      subject: 'Your order SF-0418 is confirmed',
      text: 'Thank you, Ananya.\n\nOrder summary\nThe Oxford Shirt in Sky, size M, quantity 2: ₹1,998\nDiscount (Any 2 shirts for ₹1,799): −₹199\nDelivery: Free\nTotal, including GST: ₹1,799\nDelivery address: Ananya Rao, 12 Hill Road, Bandra West, Mumbai, Maharashtra 400050\n\nStitchford customer care',
      look,
    })
    const cells = [...summary.matchAll(/<td (?:colspan="2" )?align="(left|right)" style="([^"]*)">(.*?)<\/td>/g)].map(([, side, style, words]) => [side, words, style!.includes('font-weight:600;')])
    expect(cells).toEqual([
      ['left', 'The Oxford Shirt in Sky, size M, quantity 2', false],
      ['right', '₹1,998', false],
      ['left', 'Discount (Any 2 shirts for ₹1,799)', false],
      ['right', '−₹199', false],
      ['left', 'Delivery', false],
      ['right', 'Free', false],
      ['left', 'Total, including GST', true],
      ['right', '₹1,799', true],
      ['left', 'Delivery address: Ananya Rao, 12 Hill Road, Bandra West, Mumbai, Maharashtra 400050', false],
    ])
    expect(summary).toMatch(/border-top:1px solid #d0d6d2;border-bottom:1px solid #d0d6d2;"><p style="[^"]*font-weight:600;">Order summary<\/p><table role="presentation" width="100%"/)
    // Only the order's own total is in bold, whatever an item is called.
    const named = emailHtml({ subject: 'Test', text: 'Order summary\nTotal Comfort Shirt in Sky, size M: ₹999\nTotal, including GST: ₹999', look })
    expect([...named.matchAll(/<td align="left" style="([^"]*)">(.*?)<\/td>/g)].map(([, style, words]) => [words, style!.includes('font-weight:600;')])).toEqual([
      ['Total Comfort Shirt in Sky, size M', false],
      ['Total, including GST', true],
    ])
    // The words "Order summary" alone are a line like any other.
    expect(emailHtml({ subject: 'Test', text: 'Order summary\n\nA line.', look })).not.toContain('border-bottom:1px solid #d0d6d2;"><p')
  })

  it('keeps the lines of any other paragraph as they were typed, such as closing words of two lines', () => {
    const closed = emailHtml({ subject: 'Test', text: 'Your order is on its way.\n\nWith thanks,\nStitchford', look })
    expect(closed).toMatch(/<p style="margin:0 0 18px;[^"]*">With thanks,<br>Stitchford<\/p>/)
    expect(closed).not.toContain('border-top:1px solid #d0d6d2;border-bottom')
  })

  it('reads with its picture blocked: the wordmark’s words stand in for it', () => {
    expect(html).toMatch(/<img src="https:\/\/www\.stitchford\.com\/images\/brand\/wordmark-email\.png" width="138" height="24" alt="stitchford"/)
    // A logo with nothing behind its letters stays readable where the mail program turns the email dark.
    expect(html).toMatch(/<img [^>]*background-image:linear-gradient\(#fbfcfb,#fbfcfb\);"/)
    const plain = emailHtml({ subject: 'Test', text: 'A line.', look: { ...look, picture: null, wordmark: 'Loom & Thread' } })
    expect(plain).not.toContain('<img')
    expect(plain).toContain('Loom &amp; Thread</a>')
  })

  it('never lets a name or a note become part of the page', () => {
    const attack = emailHtml({ subject: 'Hello <script>', text: 'Thank you, <img src=x onerror=alert(1)>. See https://x.in/"onmouseover="alert(1)', look: { ...look, footer: ['<b>Shop</b>'] } })
    expect(attack).not.toMatch(/<script|<img src=x|<b>|"onmouseover/)
    expect(attack).toContain('Thank you, &lt;img src=x onerror=alert(1)&gt;.')
  })
})
