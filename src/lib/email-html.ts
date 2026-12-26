/**
 * An email's words laid out for mail programs (design/DESIGN.md §12): the store's wordmark under the
 * thread's colour, the subject as the heading, the message, and who sends it. Built as mail programs
 * need it, with tables and styles on each element, and readable with its picture blocked. The words are
 * the plain text's, so both versions say the same. Pure: the colours and names are the live settings'
 * (src/server/email-look.ts).
 */

import { byLanguage } from './typeset'

export interface EmailLook {
  storeName: string
  /** Where the wordmark leads. */
  siteUrl: string
  /** The wordmark as words, for a mail program that shows no pictures, or when it has none. */
  wordmark: string
  /** The wordmark or the store's logo as a picture, with the size it is shown at. */
  picture: { src: string; width: number; height: number } | null
  colours: { ground: string; surface: string; ink: string; muted: string; hairline: string; accent: string }
  /** Under the message: the seller and where it is. */
  footer: readonly string[]
}

/** How the tax invoice in an email opens (src/server/message-details.ts): its lines are set apart from the message. */
export const INVOICE_OPENS = 'GST tax invoice'
/** How the summary of an order opens: its items with their amounts, set apart too, the amounts in a column of their own. */
export const SUMMARY_OPENS = 'Order summary'
/** What the last amount of the summary is called: its row is set in bold. */
export const SUMMARY_TOTAL = 'Total, including GST'
/** A line of the summary that ends with its amount: "The Oxford Shirt in Sky, size M: ₹999", "Delivery: Free". */
const WITH_AMOUNT = /^(.+): (−?₹[\d,]+(?:\.\d+)?|Free)$/

/** Mail programs do not load the shop's own faces: the sans serif each has. */
const FACE = "'Helvetica Neue',Helvetica,Arial,sans-serif"

export function emailHtml({ subject, text, look }: { subject: string; text: string; look: EmailLook }): string {
  const { colours } = look
  const type = (size: number, line: number, colour: string) => `font-family:${FACE};font-size:${size}px;line-height:${line}px;color:${colour};`
  const link = `color:${colours.ink};text-decoration:underline;`
  const words = (line: string) => withLinks(line, link)

  const paragraphs = text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => {
      const lines = paragraph.split('\n')
      const [title, ...rest] = lines
      const apart = (inside: string) => `<div style="margin:0 0 20px;padding:18px 0 10px;border-top:1px solid ${colours.hairline};border-bottom:1px solid ${colours.hairline};">${inside}</div>`
      if (rest.length && title === SUMMARY_OPENS) {
        // The order's items and amounts, as on its page: a row each, the total in bold, and where it goes.
        const row = (line: string) => {
          const [, label, amount] = WITH_AMOUNT.exec(line) ?? []
          const style = `padding:0 0 8px;vertical-align:top;${type(15, 22, colours.ink)}${label === SUMMARY_TOTAL ? 'font-weight:600;' : ''}`
          return amount
            ? `<tr><td align="left" style="${style}">${words(label!)}</td><td align="right" style="${style}padding-left:16px;white-space:nowrap;">${words(amount)}</td></tr>`
            : `<tr><td colspan="2" align="left" style="${style}color:${colours.muted};">${words(line)}</td></tr>`
        }
        return apart(`<p style="margin:0 0 12px;${type(16, 24, colours.ink)}font-weight:600;">${words(title)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rest.map(row).join('')}</table>`)
      }
      if (rest.length && title!.startsWith(INVOICE_OPENS)) {
        // The tax invoice: smaller, between hairlines, its first line in bold.
        const row = (line: string, bold: boolean) => `<p style="margin:0 0 8px;${type(13, 20, bold ? colours.ink : colours.muted)}${bold ? 'font-weight:600;' : ''}">${words(line)}</p>`
        return apart(`${row(title!, true)}${rest.map((line) => row(line, false)).join('')}`)
      }
      return `<p style="margin:0 0 18px;${type(16, 26, colours.ink)}">${lines.map(words).join('<br>')}</p>`
    })
    .join('\n')

  const wordmarkStyle = `display:block;border:0;font-family:${FACE};font-size:22px;line-height:24px;font-weight:600;color:${colours.ink};text-decoration:none;`
  // On a ground of its own: a mail program that turns the email dark leaves pictures as they are, and dark letters drawn on nothing would not be seen there. Such programs leave a gradient as it is too.
  const pictureStyle = `${wordmarkStyle}background-color:${colours.surface};background-image:linear-gradient(${colours.surface},${colours.surface});`
  const wordmark = look.picture
    ? `<img src="${attribute(look.picture.src)}" width="${look.picture.width}" height="${look.picture.height}" alt="${attribute(look.wordmark)}" style="${pictureStyle}">`
    : escaped(look.wordmark)

  return `<!DOCTYPE html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escaped(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${colours.ground};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${colours.ground};">
<tr><td align="center" style="padding:24px 12px 40px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:${colours.surface};border-top:4px solid ${colours.accent};">
<tr><td style="padding:24px 28px 20px;border-bottom:1px solid ${colours.hairline};"><a href="${attribute(look.siteUrl)}" style="${wordmarkStyle}">${wordmark}</a></td></tr>
<tr><td style="padding:32px 28px 14px;text-align:left;overflow-wrap:anywhere;">
<h1 style="margin:0 0 20px;${type(24, 32, colours.ink)}font-weight:600;">${sentence(subject)}</h1>
${paragraphs}
</td></tr>
<tr><td style="padding:18px 28px 28px;border-top:1px solid ${colours.hairline};text-align:left;">
${look.footer.map((line) => `<p style="margin:0 0 4px;${type(13, 20, colours.muted)}">${words(line)}</p>`).join('\n')}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>
`
}

/** Text for HTML. */
export function escaped(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const attribute = escaped

/** A web address, an email address or an Indian telephone number in the text ("https://…", "care@stitchford.com", "+91 22 6900 0418"). */
const LINKED = /https?:\/\/[^\s<>"]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+91(?: ?\d){10}(?!\d)/g

/** An address without what follows it in the sentence: its full stop, in English or in Hindi, a closing quotation mark, or a bracket opened before it. */
function withoutEnding(found: string): string {
  let address = found
  const opened = () => address.split('(').length >= address.split(')').length
  while (/[.,;:!?\u2026\u0964\u0965'\u2019\u201d\u00bb\]]$/.test(address) || (address.endsWith(')') && !opened())) address = address.slice(0, -1)
  return address
}

/** A line of text for HTML, with its addresses and telephone numbers as links. */
export function withLinks(text: string, style: string): string {
  let out = ''
  let from = 0
  for (const match of text.matchAll(LINKED)) {
    const found = withoutEnding(match[0])
    const href = found.startsWith('http') ? found : found.includes('@') ? `mailto:${found}` : `tel:${found.replace(/ /g, '')}`
    // A telephone number stays on one line.
    const shown = href.startsWith('tel:') ? found.replace(/ /g, '\u00a0') : found
    out += `${sentence(text.slice(from, match.index))}<a href="${attribute(href)}" style="${style}">${escaped(shown)}</a>`
    from = match.index + found.length
  }
  return out + sentence(text.slice(from))
}

/** Words for HTML, with order and return numbers ("SF-0419") kept on one line, and each language marked as in the shop. */
function sentence(text: string): string {
  return byLanguage(text)
    .map(({ text: words, lang }) => {
      const written = escaped(words).replace(/\b[A-Z]{1,5}-\d{3,}\b/g, '<span style="white-space:nowrap;">$&</span>')
      return lang ? `<span lang="${lang}">${written}</span>` : written
    })
    .join('')
}
