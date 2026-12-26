import type { Page } from '@playwright/test'

/*
 * A browser's own translation, as the page feels it. Nothing is translated: every Latin letter is written as
 * one of the Devanagari block, so a test can read the page back (`readBack`). What matters is how the words
 * are put into the page, and each browser does that in its own way (December 2026):
 *
 * - `chrome`: a text makes way for <font><font>…</font></font>. In another word order the first <font> holds
 *   copies of the sentence's links and amounts, and the others stand empty.
 * - `chrome-next`, already used by the translation widget of websites: a text alone is written over; a
 *   sentence of several parts is built anew from its own nodes, those left over are taken out, and later
 *   changes inside it are not translated any more.
 * - `safari`: the texts are taken out and new ones put in, without any mark on the page.
 * - `firefox`: every child is taken out and put back in the new order, the words written into the old texts.
 *
 * It runs in a world of its own beside the page, as a browser's translation does.
 */
export type Translating = 'chrome' | 'chrome-next' | 'safari' | 'firefox'
/** The order of the words in the other language: as they stand, turned round, or all in one place. */
export type WordOrder = 'same' | 'turned' | 'merged'

const LATIN = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ']
const OTHER = LATIN.map((_, at) => String.fromCharCode(0x0904 + at))

/** Words as the translated page has them. */
export const written = (text: string): string => [...text].map((letter) => OTHER[LATIN.indexOf(letter)] ?? letter).join('')
/** The page's words in Latin letters again. */
export const readBack = (text: string): string => [...text].map((letter) => LATIN[OTHER.indexOf(letter)] ?? letter).join('')

/** Runs inside the page, so it holds everything it needs. */
function translator(browser: Translating, order: WordOrder, latin: string[], other: string[]) {
  const INLINE = new Set('A ABBR B BDI BDO CITE CODE DEL EM FONT I INS LABEL MARK Q S SMALL SPAN STRONG SUB SUP TIME U'.split(' '))
  const LEFT_ALONE = new Set('SCRIPT STYLE NOSCRIPT TEXTAREA SVG svg SELECT TEMPLATE CODE'.split(' '))
  const page = document.documentElement
  const encode = (text: string) => [...text].map((letter) => other[latin.indexOf(letter)] ?? letter).join('')
  const isText = (node: Node): node is Text => node.nodeType === Node.TEXT_NODE
  const hasWords = (node: Node): node is Text => isText(node) && /\p{L}/u.test(node.data)
  const textsIn = (node: Node): Text[] => (isText(node) ? [node] : [...node.childNodes].flatMap(textsIn))
  const isInline = (node: Node): boolean =>
    node instanceof Element && INLINE.has(node.nodeName) && node.getAttribute('translate') !== 'no' && getComputedStyle(node).display === 'inline' && [...node.children].every(isInline)

  /** What each text said when it was last translated: the translator passes over its own words. */
  const said = new WeakMap<Text, string>()
  /** Sentences the next engine of Chrome has built, never looked at again. */
  const built = new WeakSet<Node>()
  /** How to give the page its own words back. */
  const undo: (() => void)[] = []

  const font = (...children: Node[]) => {
    const element = document.createElement('font')
    element.style.verticalAlign = 'inherit'
    element.append(...children)
    return element
  }
  /** The text with the elements round it, up to the sentence: those of the page, or copies. */
  const wrapped = (text: Text, words: Node, parent: Node, element: (original: Element) => Element) => {
    let inner = words
    for (let at = text.parentElement!; at !== parent; at = at.parentElement!) {
      const outer = element(at)
      outer.append(inner)
      inner = outer
    }
    return inner
  }

  function sentence(parent: Node, run: Node[]) {
    const texts = run.flatMap(textsIn).filter((text) => /\S/.test(text.data))
    if (!texts.some((text) => hasWords(text) && said.get(text) !== text.data) || built.has(parent)) return
    const first = texts[0]!
    const alone = texts.length === 1
    const inOrder = order === 'turned' ? [...texts].reverse() : texts
    const all = encode(texts.map((text) => text.data).join(''))

    if (browser === 'chrome') {
      const words = order === 'same' || alone ? null : order === 'merged' ? [new Text(all)] : inOrder.map((text) => wrapped(text, new Text(encode(text.data)), parent, (original) => original.cloneNode(false) as Element))
      for (const text of texts) {
        const shown = font(font(...(words ? (text === first ? words : []) : [new Text(encode(text.data))])))
        said.set(text, text.data)
        for (const own of textsIn(shown)) said.set(own, own.data)
        text.replaceWith(shown)
        undo.push(() => shown.isConnected && shown.replaceWith(text))
      }
    } else if (browser === 'chrome-next') {
      const before = run.map((node) => [node, textsIn(node).map((text) => [text, text.data] as const)] as const)
      const next = run.at(-1)!.nextSibling
      if (alone || order === 'same') for (const text of texts) text.data = encode(text.data)
      else {
        built.add(parent)
        const nodes = order === 'merged' ? [first] : [...run].reverse()
        for (const node of run) (node as ChildNode).remove()
        for (const text of texts) text.data = encode(text.data)
        if (order === 'merged') first.data = all
        for (const node of nodes) parent.insertBefore(node, next)
      }
      for (const text of texts) said.set(text, text.data)
      undo.push(() => {
        if (!parent.isConnected) return
        for (const [node, words] of before) {
          for (const [text, data] of words) text.data = data
          if (!alone) parent.insertBefore(node, next?.parentNode === parent ? next : null)
        }
      })
    } else if (browser === 'safari') {
      const used = new Set<Element>()
      const end = run.at(-1)!.nextSibling
      const single = alone ? first.parentNode! : parent
      const after = alone ? first.nextSibling : end
      const shown = (order === 'merged' && !alone ? [first] : inOrder).map((text) => {
        const words = new Text(order === 'merged' && !alone ? all : encode(text.data))
        said.set(words, words.data)
        return [text, words] as const
      })
      const paths = new Map(texts.map((text) => [text, [] as Element[]]))
      if (!alone) for (const text of texts) for (let at = text.parentElement!; at !== parent; at = at.parentElement!) paths.get(text)!.push(at)
      if (alone) first.remove()
      else for (const node of run) for (const one of [node, ...(node instanceof Element ? [node, ...node.querySelectorAll('*')].flatMap((element) => [...element.childNodes]) : [])]) (one as ChildNode).remove()
      for (const [text, words] of shown) {
        let inner: Node = words
        if (!(order === 'merged' && !alone))
          for (const element of paths.get(text)!) {
            const outer = used.has(element) ? (element.cloneNode(false) as Element) : element
            used.add(element)
            outer.append(inner)
            inner = outer
          }
        single.insertBefore(inner, after)
      }
    } else {
      const end = run.at(-1)!.nextSibling
      const nodes = order === 'merged' && !alone ? [first] : order === 'turned' ? [...run].reverse() : run
      for (const node of run) (node as ChildNode).remove()
      for (const text of texts) text.data = encode(text.data)
      if (order === 'merged' && !alone) first.data = all
      for (const text of texts) said.set(text, text.data)
      for (const node of nodes) parent.insertBefore(node, end)
    }
  }

  function translate(parent: Node) {
    const runs: Node[][] = [[]]
    for (const child of [...parent.childNodes]) {
      if (isText(child) || isInline(child)) runs.at(-1)!.push(child)
      else {
        runs.push([])
        if (child instanceof Element && !LEFT_ALONE.has(child.nodeName) && child.getAttribute('translate') !== 'no') translate(child)
      }
    }
    for (const run of runs) if (run.length) sentence(parent, run)
  }

  let on = true
  const observer = new MutationObserver(() => setTimeout(whole, 120))
  function whole() {
    // The original has been asked for since the page last changed.
    if (!on) return
    observer.disconnect()
    translate(document.body)
    observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  }

  const { lang } = page
  if (browser !== 'safari') page.lang = 'hi'
  if (browser.startsWith('chrome')) page.classList.add('translated-ltr')
  whole()
  return {
    /** "Show original" in Chrome. Safari and Firefox load the page again. */
    original() {
      on = false
      observer.disconnect()
      for (const step of undo.reverse()) step()
      page.classList.remove('translated-ltr')
      page.lang = lang.split('-')[0]!
    },
  }
}

/** Starts the translation of the page now open; answers how to ask for the original. */
export async function translatePage(page: Page, browser: Translating, order: WordOrder): Promise<{ original: () => Promise<void> }> {
  const cdp = await page.context().newCDPSession(page)
  const { frameTree } = await cdp.send('Page.getFrameTree')
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'translation' })
  const run = async (expression: string) => {
    const { exceptionDetails } = await cdp.send('Runtime.evaluate', { contextId: executionContextId, expression })
    if (exceptionDetails) throw new Error(`The translator failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`)
  }
  await run(`globalThis.translation = (${translator.toString()})(${JSON.stringify(browser)}, ${JSON.stringify(order)}, ${JSON.stringify(LATIN)}, ${JSON.stringify(OTHER)}); undefined`)
  return { original: () => run('translation.original()') }
}
