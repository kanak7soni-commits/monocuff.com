/*
 * A customer may read the shop in Hindi or Tamil through the browser's own translation. The translator takes
 * out the text React wrote and puts its own in its place: Chrome <font> elements, which can hold copies of the
 * links and amounts of the sentence, in the order of the other language; Safari new texts; Firefox the old
 * texts in a new order, without those it has no use for. React is not told. Its next change to the sentence
 * failed ("Something went wrong" after Add to bag), or it went to a text no longer on the page, so that the old
 * total stayed there.
 *
 * So for each element whose words the translator has replaced, the children React knows are kept here (`own`),
 * and what stands on the page instead of them (`added`). A change by React is made to `own`; once React has
 * finished, the page is given the sentence as React has it, in new text nodes, which the translator then
 * translates like any other new text.
 *
 * Until a translation begins, nothing is changed: one observer looks on.
 */

type Sentence = {
  /** The children as React knows them, in their order. */
  own: Node[]
  /** What stands on the page among them, or instead of them. */
  added: Set<Node>
  /** The texts whose words are to be offered to the translator anew. */
  again: Set<Node>
}

/** The elements a sentence runs through. Any other ends it. */
const INLINE = new Set('A ABBR B BDI BDO BIG CITE CODE DEL DFN EM FONT I INS KBD LABEL MARK Q S SAMP SMALL SPAN STRONG SUB SUP TIME U VAR'.split(' '))

const isText = (node: Node) => node.nodeType === Node.TEXT_NODE
const hasWords = (node: Node) => isText(node) && /\S/.test(node.nodeValue ?? '')
const isFont = (node: Node) => node.nodeName === 'FONT'

/** What React keeps on an element or text of its own. The name of the property ends differently in every tab. */
function kept(node: Node, name: '__reactFiber$' | '__reactProps$'): { children?: unknown } | undefined {
  const key = Object.keys(node).find((one) => one.startsWith(name))
  return key ? (node as unknown as Record<string, { children?: unknown }>)[key] : undefined
}

/**
 * Safari leaves no mark. There a text of React's is gone, and in the same element stands one React does not
 * know. React itself writes such a text only where an element holds nothing but words.
 */
function madeWay({ target, removedNodes }: MutationRecord, _: number, records: MutationRecord[]): boolean {
  if (![...removedNodes].some((node) => hasWords(node) && !node.isConnected && kept(node, '__reactFiber$'))) return false
  if (typeof kept(target, '__reactProps$')?.children !== 'object') return false
  return records.some((other) => other.target === target && [...other.addedNodes].some((node) => hasWords(node) && !kept(node, '__reactFiber$')))
}

export function followTranslator(): void {
  const proto = Node.prototype
  const { insertBefore, removeChild } = proto
  const nodeValue = Object.getOwnPropertyDescriptor(proto, 'nodeValue')!
  const textContent = Object.getOwnPropertyDescriptor(proto, 'textContent')!

  const page = document.documentElement
  const { lang } = page
  /** Chrome marks the page before it changes the first word, and takes the mark away with "Show original". */
  const isMarked = () => /\btranslated-/.test(page.className)
  /** The first sign of a translation: Chrome's mark, the new language of the page (Firefox), or the words themselves. */
  const begins = (records: MutationRecord[]) => isMarked() || page.lang !== lang || records.some(({ addedNodes }) => [...addedNodes].some(isFont)) || records.some(madeWay)

  const sentences = new WeakMap<Node, Sentence>()
  /** The parent of a node React holds, for as long as the translator keeps it off the page. */
  const home = new WeakMap<Node, Node>()
  /** The words of a text before the translator wrote over them. */
  const words = new WeakMap<Node, string>()
  /** The parents React has changed since the page was last put right. */
  const changed = new Set<Node>()
  let following = false
  let marked = false

  const observer = new MutationObserver(learn)
  observer.observe(document, { subtree: true, childList: true, characterData: true, characterDataOldValue: true })
  observer.observe(page, { attributes: true, attributeFilter: ['class', 'lang'] })

  /** Takes in what the translator has done: while it is followed, every change React makes is taken off the list first. */
  function learn(records: MutationRecord[]) {
    if (!following) {
      if (!begins(records)) return
      following = true
      followReact()
    }
    const changes = new Map<Node, MutationRecord[]>()
    for (const record of records) {
      const { type, target, oldValue } = record
      if (type === 'characterData' && !words.has(target)) words.set(target, oldValue ?? '')
      else if (type === 'childList' && !(target as Element).closest?.('font')) changes.set(target, [...(changes.get(target) ?? []), record])
    }
    for (const [parent, list] of changes) learnOf(parent, list)
    if (marked && !isMarked()) showOriginal()
    marked = isMarked()
  }

  function learnOf(parent: Node, list: MutationRecord[]) {
    // The children before these changes: undone one by one, from the last to the first.
    const own: Node[] = [...parent.childNodes]
    const added = new Set<Node>()
    for (const { addedNodes, removedNodes, previousSibling } of [...list].reverse()) {
      for (const node of addedNodes) {
        added.add(node)
        if (own.includes(node)) own.splice(own.indexOf(node), 1)
      }
      own.splice(previousSibling ? own.indexOf(previousSibling) + 1 : 0, 0, ...removedNodes)
    }
    // Safari also takes the elements of a sentence out of one another, when their words have gone already.
    const isPart = (node: Node) => hasWords(node) || INLINE.has(node.nodeName)
    if (![...added].some((node) => isFont(node) || hasWords(node)) && !list.some(({ removedNodes }) => [...removedNodes].some(isPart))) return
    let sentence = sentences.get(parent)
    if (!sentence) {
      sentences.set(parent, (sentence = { own, added: new Set(), again: new Set() }))
      for (const node of own) home.set(node, parent)
    }
    for (const node of added) if (!sentence.own.includes(node)) sentence.added.add(node)
  }

  /** Gives the page the children of a parent as React knows them. */
  function settle(parent: Node, { own, added, again }: Sentence) {
    for (const node of added) if (node.parentNode === parent) removeChild.call(parent, node)
    added.clear()
    const kept = new Set(own)
    let next: Node | null = null
    for (const node of [...own].reverse()) {
      const before = words.get(node)
      if (before !== undefined) nodeValue.set!.call(node, before)
      words.delete(node)
      let follower = node.nextSibling
      while (follower && !kept.has(follower)) follower = follower.nextSibling
      if (node.parentNode !== parent) again.add(node)
      if (node.parentNode !== parent || follower !== next) insertBefore.call(parent, node, next)
      next = node
    }
  }

  /** Puts a sentence right, with every element inside it: its words can stand in any of them. */
  function renew(parent: Node) {
    const sentence = sentences.get(parent)
    if (sentence) {
      settle(parent, sentence)
      for (const node of sentence.again) {
        if (!hasWords(node) || node.parentNode !== parent) continue
        // The translator passes over a text it has translated before.
        const copy = document.createTextNode(node.nodeValue!)
        insertBefore.call(parent, copy, node)
        removeChild.call(parent, node)
        sentence.added.add(copy)
        // The translator still knows this text, and may write to it where nobody sees it.
        words.set(node, node.nodeValue!)
      }
      sentence.again.clear()
      if (!sentence.added.size) sentences.delete(parent)
    }
    for (const child of [...parent.childNodes]) if (INLINE.has(child.nodeName)) renew(child)
  }

  function tidy() {
    learn(observer.takeRecords())
    const parents = [...changed]
    changed.clear()
    for (let node of parents) {
      while (INLINE.has(node.nodeName) && node.parentNode) node = node.parentNode
      renew(node)
    }
    observer.takeRecords()
  }

  /** The customer asked for the original again: the page is React's own once more. */
  function showOriginal(parent: Node = page) {
    const sentence = sentences.get(parent)
    if (sentence) settle(parent, sentence)
    sentences.delete(parent)
    // An element the translator left out of a sentence is back by now, and may have lost its words as well.
    for (const child of [...parent.childNodes]) showOriginal(child)
    observer.takeRecords()
  }

  /** Takes a node off the list of the parent whose child it was. */
  function leave(node: Node) {
    const own = sentences.get(home.get(node) ?? node)?.own
    if (own?.includes(node)) own.splice(own.indexOf(node), 1)
    home.delete(node)
  }

  /** Where on the page a change to an element shows: the translator may have left the element itself out. */
  function placeOf(element: Node | null | undefined): Node | undefined {
    let at = element
    while (at && !at.isConnected) {
      while (at.parentNode) at = at.parentNode
      at = home.get(at)
    }
    return at ?? undefined
  }

  function followReact() {
    /** Makes a change of React's, and none of it is taken for the translator's. What React builds off the page is its own affair. */
    function change<T>(parent: Node, make: () => T, plainly: () => T): T {
      learn(observer.takeRecords())
      const place = placeOf(parent)
      if (!place) return plainly()
      const result = make()
      observer.takeRecords()
      if (!changed.size) queueMicrotask(tidy)
      changed.add(place)
      return result
    }

    function insert<T extends Node>(parent: Node, node: T, before: Node | null): T {
      const plainly = () => insertBefore.call(parent, node, before) as T
      return change(parent, () => {
        const nodes: Node[] = node.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? [...node.childNodes] : [node]
        nodes.forEach(leave)
        const sentence = sentences.get(parent)
        if (sentence) {
          if (before && before.parentNode !== parent) settle(parent, sentence)
          const at = before ? sentence.own.indexOf(before) : -1
          sentence.own.splice(at < 0 ? sentence.own.length : at, 0, ...nodes)
          for (const one of nodes) home.set(one, parent)
        }
        return insertBefore.call(parent, node, before?.parentNode === parent ? before : null) as T
      }, plainly)
    }

    proto.insertBefore = function <T extends Node>(this: Node, node: T, before: Node | null) {
      return insert(this, node, before)
    }
    proto.appendChild = function <T extends Node>(this: Node, node: T) {
      return insert(this, node, null)
    }
    proto.removeChild = function <T extends Node>(this: Node, node: T) {
      const plainly = () => removeChild.call(this, node) as T
      return change(this, () => {
        leave(node)
        return (node.parentNode ? removeChild.call(node.parentNode, node) : node) as T
      }, plainly)
    }
    Object.defineProperty(proto, 'nodeValue', {
      ...nodeValue,
      set(this: Node, value: string | null) {
        const plainly = () => nodeValue.set!.call(this, value)
        const parent = this.parentNode ?? home.get(this)
        if (!isText(this) || !parent) return plainly()
        change(parent, () => {
          plainly()
          words.delete(this)
          let sentence = sentences.get(parent)
          // Where an element has only words, React writes to whatever text it finds there.
          if (!sentence || sentence.added.has(this)) {
            sentences.set(parent, (sentence = { own: [...parent.childNodes], added: new Set(), again: new Set() }))
            for (const node of sentence.own) home.set(node, parent)
          }
          // A translation of the earlier words may still be on its way to this text.
          sentence.again.add(this)
        }, plainly)
      },
    })
    Object.defineProperty(proto, 'textContent', {
      ...textContent,
      set(this: Node, value: string | null) {
        const plainly = () => textContent.set!.call(this, value)
        if (isText(this)) this.nodeValue = value
        else
          change(this, () => {
            sentences.delete(this)
            plainly()
          }, plainly)
      },
    })
  }
}
