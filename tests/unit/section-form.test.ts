/** The form for one section of a page: what it says of a part that follows a choice in Settings. */
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { contentPages } from '@/content'
import type { Block, Conditional } from '@/content/types'
import { offeredLine } from '@/lib/site/block-editing'

// The choice of a photograph or a product asks the server, and is no part of this.
vi.mock('@/ui/admin/PhotoPicker', () => ({ PhotoPicker: () => null }))
vi.mock('@/ui/admin/ProductPicker', () => ({ ProductPicker: () => null }))

const { ToolsContext } = await import('@/ui/admin/BlockEditor/parts')
const { SectionForm } = await import('@/ui/admin/BlockEditor/SectionForm')
const { factValues } = await import('@/lib/site/facts')
const { startingSettings } = await import('@/lib/site/starting-settings')

const tools = {
  idBase: 'blocks',
  name: 'blocks',
  facts: [],
  values: factValues(startingSettings),
  linkChoices: [],
  canUpload: false,
  readOnly: false,
  variant: 'page' as const,
  products: {},
  rememberProduct: () => {},
}
const formOf = (block: Block) =>
  renderToStaticMarkup(h(ToolsContext, { value: tools }, h(SectionForm, { block, index: 0, blocks: [block], update: () => {}, errors: {}, id: 'one', anchorFollows: false, onAnchorTyped: () => {} })))

/** The points, rows and questions of a section, each with its condition. */
const partsOf = (block: Block): Conditional[] => {
  const parts = block.type === 'list' || block.type === 'faq' ? block.items : block.type === 'table' ? block.rows : []
  return parts.flatMap((part) => (typeof part === 'object' && !Array.isArray(part) ? [part] : []))
}

describe('a part of a section that follows a choice in Settings', () => {
  it('says when it is shown, under a point, a row of a table and a question alike', () => {
    const kinds = new Set<string>()
    for (const block of contentPages.flatMap((page) => page.blocks)) {
      const lines = partsOf(block).flatMap(({ offered }) => (offered ? [`${offeredLine(offered)}.`] : []))
      if (!lines.length) continue
      kinds.add(block.type)
      const form = formOf(block)
      for (const line of new Set(lines)) expect(form.split(line).length - 1, `${block.type}: ${line}`).toBe(lines.filter((other) => other === line).length)
    }
    expect([...kinds].sort()).toEqual(expect.arrayContaining(['list', 'table']))
  })
})
