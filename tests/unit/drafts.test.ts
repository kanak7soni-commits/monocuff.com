import { describe, expect, it } from 'vitest'
import type { Block } from '@/content/types'
import { pageDocumentSchema, storyDocumentSchema, type HomeDocument, type PageDocument, type StoryDocument } from '@/lib/site/content'
import { DRAFT_MAX, drawableBlocks, drawableHome, drawableMenus, drawablePage, drawableStory, editorShape, unsafeAddress, unsafeAddresses } from '@/lib/site/drafts'
import { newBlock, BLOCK_KINDS } from '@/lib/site/block-editing'
import { startingSettings } from '@/lib/site/starting-settings'

/* Unfinished drafts (src/lib/site/drafts.ts): what Save draft accepts, and how a preview draws one. */

describe('an address in a draft', () => {
  it('may be unfinished or lead nowhere yet', () => {
    for (const href of ['', 'help/ret', '/help/not-yet', 'https://', 'https://exam', 'mailto:', 'tel:+91', '#refunds', '{{whatsappHref}}', 'www.example.com']) expect([href, unsafeAddress(href)]).toEqual([href, false])
  })

  it('is never of a kind the shop does not link to, however it is written', () => {
    for (const href of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'vbscript:x', 'http://example.com', '//other.example', '/\\other.example', '\\\\other.example', 'javascript:{{storePhone}}'])
      expect([href, unsafeAddress(href)]).toEqual([href, true])
  })

  it('is found wherever it is: a button, a link in words, a photograph', () => {
    const problems = unsafeAddresses({
      title: 'Festive shirts',
      actions: [{ label: 'Shop', href: '/men' }, { label: 'Shop', href: 'javascript:alert(1)' }],
      blocks: [{ type: 'p', text: 'See [this](data:text/html,x).' }, { type: 'image', src: 'https://other.example/a.jpg', alt: '' }, { type: 'image', src: '', alt: '' }],
    })
    expect(Object.keys(problems)).toEqual(['actions.1.href', 'blocks.0.text', 'blocks.1.src'])
  })
})

describe('an unfinished value', () => {
  const page = { title: 'Festive shirts', description: '', blocks: BLOCK_KINDS.map((kind) => newBlock(kind.type)) }

  it('keeps the editor’s shape with every field empty', () => {
    expect(pageDocumentSchema.safeParse(page).success).toBe(false)
    expect(editorShape(pageDocumentSchema, page)).toBe(true)
  })

  it('is refused when it is not the editor’s: another type, a section of no known kind, or far too long', () => {
    expect(editorShape(pageDocumentSchema, 'words')).toBe(false)
    expect(editorShape(pageDocumentSchema, { title: 'A page' })).toBe(false)
    expect(editorShape(pageDocumentSchema, { ...page, blocks: 'none' })).toBe(false)
    expect(editorShape(pageDocumentSchema, { ...page, blocks: [{ type: 'script', text: 'x' }] })).toBe(false)
    expect(editorShape(pageDocumentSchema, { ...page, intro: 'x'.repeat(DRAFT_MAX) })).toBe(false)
  })

  it('is drawn in the preview without its empty parts', () => {
    expect(drawableBlocks(page.blocks as Block[]).map((b) => b.type)).toEqual(['sizeChart'])
    const drawn = drawablePage({
      ...page,
      actions: [{ label: 'Shop shirts', href: '/men' }, { label: '', href: '/men' }, { label: 'Read', href: 'help' }],
      blocks: [
        { type: 'list', items: ['Cotton', ''] },
        { type: 'gallery', images: [{ src: '/images/editorial/folded-shirts-on-shelves.jpg', alt: '' }, { src: '', alt: '' }] },
        { type: 'image', src: '/uploads/site/a.jpg', alt: 'No size kept' },
        { type: 'p', text: 'A paragraph far shorter than it will be.' },
      ],
    } as unknown as PageDocument)
    expect(drawn.actions).toEqual([{ label: 'Shop shirts', href: '/men' }])
    expect(drawn.blocks).toMatchObject([{ type: 'list', items: ['Cotton'] }, { type: 'image', src: '/images/editorial/folded-shirts-on-shelves.jpg' }, { type: 'p' }])
  })

  it('is drawn with its links that follow a store detail', () => {
    const chat = { label: 'Chat with us on WhatsApp', href: '{{whatsappHref}}' }
    expect(drawablePage({ ...page, actions: [chat, { label: 'Write to us', href: '{{nothing' }], blocks: [{ type: 'button', ...chat }] } as unknown as PageDocument)).toMatchObject({ actions: [chat], blocks: [{ type: 'button', ...chat }] })
    const { menus } = startingSettings
    const [column, ...columns] = menus.footer.columns
    const drawn = drawableMenus({ ...menus, menuLinks: [chat], footer: { ...menus.footer, columns: [{ ...column!, links: [chat, { label: 'Help', href: 'help' }] }, ...columns] } })
    expect([drawn.menuLinks, drawn.footer.columns[0]!.links]).toEqual([[chat], [chat]])
  })

  it('of a story is drawn without a main photograph, dated today', () => {
    const story = { title: 'Linen', description: '', standfirst: '', category: 'Care', side: 'both', author: '', date: '', hero: { src: '', alt: '' }, blocks: [{ type: 'p', text: '' }], productSlugs: [], readNext: '' }
    expect(editorShape(storyDocumentSchema, story)).toBe(true)
    expect(drawableStory(story as unknown as StoryDocument, '2026-10-31')).toMatchObject({ date: '2026-10-31', hero: { src: '' }, teaser: undefined, blocks: [] })
  })

  it('of the home page keeps the shop’s photograph until another is chosen', () => {
    const photo = { src: '/images/editorial/folded-shirts-on-shelves.jpg', alt: 'Shirts folded on a shelf' }
    const published = { hero: photo, phoneHero: photo } as unknown as HomeDocument
    const draft = { hero: { src: '', alt: '' }, phoneHero: photo, categoryFeature: { show: 'photo', slug: '' }, sections: [{ type: 'words', shown: true, heading: '', photo: { src: '', alt: '' } }] } as unknown as HomeDocument
    const drawn = drawableHome(draft, published)
    expect(drawn.hero).toEqual(photo)
    expect(drawn.sections?.[0]).toMatchObject({ heading: '', photo: undefined })
  })
})
