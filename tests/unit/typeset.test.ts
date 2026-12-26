import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { afterDropCap, byLanguage, keepUnits } from '@/lib/typeset'
import { Typeset } from '@/ui/Typeset'
import { Count } from '@/ui/Count'
import { Measure } from '@/ui/Typeset/Measure'

const markup = (text: string) => renderToStaticMarkup(createElement(Typeset, { text }))
const plain = (html: string) => html.replace(/<[^>]+>/g, '')

describe('a number and its unit', () => {
  it.each([
    ['Machine wash at 30 °C, inside out', 'Machine wash at 30\u00a0°C, inside out'],
    ['Monday to Saturday, 10 am to 7 pm IST', 'Monday to Saturday, 10\u00a0am to 7\u00a0pm IST'],
    ['Coimbatore, Tamil Nadu. 110 g per square metre', 'Coimbatore, Tamil Nadu. 110\u00a0g per square metre'],
    ['5 to 9 cm bigger, or 33½ cm', '5 to 9\u00a0cm bigger, or 33½\u00a0cm'],
  ])('stay on one line: %s', (text, kept) => {
    expect(keepUnits(text)).toBe(kept)
  })

  it('leaves every other space alone', () => {
    for (const text of ['We reply within 1 working day', 'Size 40 among 12 garments', '4 colours', 'Any 2 gifts', 'Order 5 amber buttons']) expect(keepUnits(text), text).toBe(text)
  })
})

describe('T-shirt', () => {
  it('is never broken at its hyphen, and the words read as written', () => {
    expect(markup('T-shirts')).toBe('<span class="unbroken">T-shirts</span>')
    expect(markup('The Heavyweight T-Shirt')).toBe('<span>The Heavyweight <span class="unbroken">T-Shirt</span></span>')
    expect(markup('T-shirts and a T-shirt')).toBe('<span><span class="unbroken">T-shirts</span> and a <span class="unbroken">T-shirt</span></span>')
    expect(markup('1 sold and not yet packed (SF-0421)')).toBe('<span>1 sold and not yet packed (<span class="unbroken">SF-0421</span>)</span>')
    // A telephone number stays on one line, however it is grouped; a PIN code, sizes and years are words like others.
    for (const phone of ['+91 22 6900 0418', '1800 123 4567', '98200 00000', '+91 98200 11223']) expect(markup(`Call ${phone}, please`)).toBe(`<span>Call <span class="unbroken">${phone}</span>, please</span>`)
    for (const words of ['Sizes 38 40 42 44', 'Mumbai 400050', 'in 2025 and 2026', 'Invoice STF/26-27/0419, 2 items']) expect(markup(words)).toBe(words)
    for (const text of ['The Heavyweight T-Shirt', 'T-shirts and a T-shirt', 'The Oxford Shirt']) expect(plain(markup(text))).toBe(text)
  })

  it('adds nothing to words without one', () => {
    expect(markup('The Oxford Shirt')).toBe('The Oxford Shirt')
  })
})

describe('an amount', () => {
  it('is set in the shop face on one line, whatever the words around it are set in', () => {
    expect(markup('₹100')).toBe('<span class="price">₹100</span>')
    expect(markup('Get ₹100 off your first order')).toBe('<span>Get <span class="price">₹100</span> off your first order</span>')
    expect(markup('T-shirts from ₹599. Free delivery from ₹1,48,000.')).toBe('<span><span class="unbroken">T-shirts</span> from <span class="price">₹599</span>. Free delivery from <span class="price">₹1,48,000</span>.</span>')
    // The full stop and the comma after an amount belong to the sentence.
    expect(markup('₹999, or ₹749.50')).toBe('<span><span class="price">₹999</span>, or <span class="price">₹749.50</span></span>')
    expect(plain(markup('Shirts from ₹699, delivered free.'))).toBe('Shirts from ₹699, delivered free.')
  })
})

describe('words of several parts', () => {
  it('stand in one element, so that a link, a title or a message laid out as a row does not divide them', () => {
    for (const text of ['Cancel order SF-0419?', 'Shirts from ₹699', 'Call +91 22 6900 0418', 'Two\nlines', 'Kurtas कुर्ते']) {
      expect(markup(text), text).toMatch(/^<span>.*<\/span>$/)
      expect(createElement(Typeset, { text }).type({ text }), text).not.toBeInstanceOf(Array)
    }
  })
})

describe('a line break', () => {
  it('is one in the shop, and a blank line an empty one, as typed or as a form sends it', () => {
    expect(markup('14, Marine Drive\nMumbai 400020')).toBe('<span>14, Marine Drive<br/>Mumbai 400020</span>')
    expect(markup('Line one\r\nLine two\r\n\r\nNew paragraph')).toBe('<span>Line one<br/>Line two<br/><br/>New paragraph</span>')
    expect(markup('T-shirts from ₹599.\nOpen 10 am to 7 pm')).toBe('<span><span class="unbroken">T-shirts</span> from <span class="price">₹599</span>.<br/>Open 10\u00a0am to 7\u00a0pm</span>')
  })
})

describe('words in another language of India', () => {
  it('are marked as such, with the digits, signs and spaces between them, so that a screen reader reads them in it', () => {
    expect(markup('₹999 से अधिक के ऑर्डर पर मुफ़्त डिलीवरी')).toBe('<span><span class="price">₹999</span> <span lang="hi">से अधिक के ऑर्डर पर मुफ़्त डिलीवरी</span></span>')
    expect(markup('कमीज़ें ₹699 से शुरू। Free delivery')).toBe('<span><span lang="hi">कमीज़ें <span class="price">₹699</span> से शुरू।</span> Free delivery</span>')
    expect(markup('सफ़ेद')).toBe('<span lang="hi">सफ़ेद</span>')
    expect(byLanguage('Kurtas कुर्ते, 100% cotton')).toEqual([{ text: 'Kurtas ' }, { text: 'कुर्ते', lang: 'hi' }, { text: ', 100% cotton' }])
    expect(byLanguage('வணக்கம் and নমস্কার').map((run) => run.lang)).toEqual(['ta', undefined, 'bn'])
  })

  it('are marked wherever the shop writes what an item is made of, its colour and its name', () => {
    const shown = ['src/app/(shop)', 'src/app/(checkout)', 'src/ui']
      .flatMap((dir) => readdirSync(dir, { recursive: true }).map((name) => join(dir, String(name))))
      .filter((path) => path.endsWith('.tsx') && !path.startsWith(join('src', 'ui', 'admin')))
    const asTheyAre = shown.flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(/(?:>|^\s*)\{((?:line|piece|item|form|product|card|colour|chosen|fabric|l)(?:\.\w+)*\.(?:fabricLine|colourName|name|origin|weight|usedFor)|lineDetail\(\w+\))\}(?:<|$)/gm)].map(
        ([, words]) => `${path}: ${words}`,
      ),
    )
    expect(shown.length).toBeGreaterThan(100)
    expect(asTheyAre).toEqual([])
    // A name inside a sentence as well: the whole sentence is written by Typeset.
    const inSentences = shown.flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(/(?<![$=])\{((?:inSentence|shortName|pieceList|piecesInSentence|itemNames|nameWithFabric|nameInColour|lineTitle|fabricFacts)\([^}]*)\}/g)].map(([, words]) => `${path}: ${words}`),
    )
    expect(inSentences).toEqual([])
    // Telephone numbers and hours of the day, which stay on one line.
    const numbers = shown.flatMap((path) => [...readFileSync(path, 'utf8').matchAll(/(?<![$=])\{((?:\w+\.)*(?:phone|hours|hoursAlone|pickupHours|helpLabel))\}(?!<\/span>)/g)].map(([, words]) => `${path}: ${words}`))
    expect(numbers).toEqual([])
  })

  it('change nothing in the words, and nothing at all in English ones', () => {
    for (const text of ['₹999 से अधिक के ऑर्डर पर मुफ़्त डिलीवरी', 'Kurtas कुर्ते, 100% cotton', 'నమస్కారం', '।'])
      expect(byLanguage(text).map((run) => run.text).join(''), text).toBe(text)
    expect(byLanguage('Free delivery on orders of ₹999 or more')).toEqual([{ text: 'Free delivery on orders of ₹999 or more' }])
    expect(markup('Men’s shirts')).toBe('Men’s shirts')
  })
})

describe('the first word of a story, set with a drop cap', () => {
  it('keeps the space after a word of one letter, which would fall away at the start of the line', () => {
    expect(afterDropCap('A shirt that fits well looks neat.')).toBe('A\u00a0shirt that fits well looks neat.')
    expect(afterDropCap('“I wear it daily,” she says.')).toBe('“I\u00a0wear it daily,” she says.')
    expect(afterDropCap('**A** shirt')).toBe('**A**\u00a0shirt')
    for (const text of ['The Oxford weave', '3 shirts', 'At home']) expect(afterDropCap(text), text).toBe(text)
  })
})

describe('a measurement', () => {
  it('has tabular digits and a proportional point, fraction and dash', () => {
    const measure = (value: number | string) => renderToStaticMarkup(createElement(Measure, { value }))
    expect(measure(56)).toBe('<span class="num">56</span>')
    expect(measure(47.5)).toBe('<span class="num">47</span>.<span class="num">5</span>')
    expect(measure('36.5–38')).toBe('<span class="num">36</span>.<span class="num">5</span>–<span class="num">38</span>')
    expect(plain(measure('3XL'))).toBe('3XL')
  })

  it('is set like a grouped count, whose comma would print as wide as a digit', () => {
    const count = (n: number) => renderToStaticMarkup(createElement(Count, { n }))
    expect(count(204)).toBe('<span class="num">204</span>')
    expect(count(104_250)).toBe('<span class="num">1</span>,<span class="num">04</span>,<span class="num">250</span>')
    // No figure is grouped inside tabular digits anywhere else.
    const src = join(process.cwd(), 'src')
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tsx'))
    expect(files.length).toBeGreaterThan(200)
    expect(files.filter((name) => /\bnum\b[^>]*>\{[^}]*toLocaleString/.test(readFileSync(join(src, name), 'utf8')))).toEqual([])
  })
})
