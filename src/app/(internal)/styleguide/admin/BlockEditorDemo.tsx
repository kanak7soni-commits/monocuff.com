'use client'

import { useState } from 'react'
import type { Block } from '@/content/types'
import { factOptions, startingFacts } from '@/lib/site/facts'
import { FIXED_SHOP_PATHS } from '@/lib/site/links'
import { AdminSection } from '@/ui/admin/AdminSection'
import { BlockEditor } from '@/ui/admin/BlockEditor'
import type { PickedProduct } from '@/ui/admin/ProductPicker'

const FACTS = factOptions(startingFacts)
const PATHS = [...FIXED_SHOP_PATHS, '/help/delivery', '/help/returns', '/help/contact', '/legal/cookies', '/help/size-guide', '/products/the-oxford-shirt']

const PRODUCTS: Record<string, PickedProduct> = {
  'the-oxford-shirt': { slug: 'the-oxford-shirt', name: 'The Oxford Shirt', fabricLine: 'in Oxford cotton', price: 999_00 as PickedProduct['price'], side: 'men', image: { src: '/images/products/the-oxford-shirt/white-front.jpg', width: 1600, height: 2000, alt: '' }, inShop: true, hiddenWith: null },
}

/** A page's sections in each state: conditions, one-side wording, a table, questions, a photograph and a product, with a problem and house-style notes. */
const BLOCKS: Block[] = [
  { type: 'h2', text: 'Women’s clothing', id: 'women', oneSide: { women: 'Clothing sizes' }, shownWhen: ['both', 'women'] },
  { type: 'p', text: 'Free returns within {{returnDays}} days. [Read the size guide](/help/size-guide) if you are between sizes!', shownWhen: ['both', 'women'] },
  {
    type: 'table',
    caption: 'Delivery times in working days',
    head: ['Where', 'Standard', 'Express'],
    numeric: [false, true, true],
    rows: [['Metro cities', '2–3', '1'], { cells: ['Rest of India', '4–6', '—'], shownWhen: ['both'] }],
  },
  { type: 'list', items: ['Chest: around the fullest part.', { text: 'Sleeve: from the shoulder seam to the end of the cuff.', shownWhen: ['both', 'men'] }] },
  { type: 'faq', items: [{ question: 'How long do I have to return an item?', answer: '{{returnDays}} days from delivery.' }] },
  { type: 'image', src: '/images/fabrics/oxford-cotton.jpg', alt: 'Oxford cotton in white, close up, showing its basket weave', title: 'Oxford cotton, up close.', layout: 'wide' },
  { type: 'quote', text: 'Measure a shirt that fits you well, laid flat, and compare it with the chart.', cite: 'Meera Iyer, who writes our guides' },
  { type: 'product', slug: 'the-oxford-shirt' },
  { type: 'sizeChart', chart: 'shirts', unit: 'cm' },
]

/** BlockEditor in a working state for /styleguide/admin (nothing is saved). */
export function BlockEditorDemo() {
  const [blocks, setBlocks] = useState<Block[]>(BLOCKS)
  return (
    <AdminSection
      title="BlockEditor"
      description="A page's or story's sections: open one to edit it, move it, remove it (with Undo), add a section from the menu, Add link, Insert a fact, When the shop sells one side, live checks under each section."
    >
      <BlockEditor
        blocks={blocks}
        onChange={(next) => setBlocks(next)}
        errors={{ 'blocks.1.text': 'There is no page at /services/fitings. Check the address, or choose a page from the list.' }}
        variant="page"
        facts={FACTS}
        paths={PATHS}
        products={PRODUCTS}
        canUpload={false}
      />
    </AdminSection>
  )
}
