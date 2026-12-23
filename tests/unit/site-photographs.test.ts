import { describe, expect, it } from 'vitest'
import { mediaUploadSchema, nameFromFile, withPhotographReplaced } from '@/lib/site/media'

describe('the photographs library', () => {
  it('names a photograph after its file until staff name it', () => {
    expect(nameFromFile('oxford_shirt-cuff.JPG')).toBe('Oxford shirt cuff')
    expect(nameFromFile('IMG_2034.HEIC')).toBe('IMG 2034')
    expect(nameFromFile('.jpg')).toBe('Photograph')
    expect(nameFromFile('{{name}}.png')).toBe('Name')
    expect(nameFromFile(`${'long '.repeat(40)}.jpg`).length).toBeLessThanOrEqual(80)
  })

  it('takes an upload whose description is still to come, but not a poor one', () => {
    expect(mediaUploadSchema.safeParse({ name: 'Cuff', alt: '' }).success).toBe(true)
    expect(mediaUploadSchema.safeParse({ name: 'Cuff', alt: 'IMG_2034.jpg' }).success).toBe(false)
  })
})

describe('a photograph replaced everywhere', () => {
  const to = { src: '/uploads/site/2026/b.jpg', width: 2000, height: 1500, alt: 'A white linen shirt drying on a line in the shade.' }
  const page = {
    title: 'About',
    hero: { src: '/images/editorial/a.jpg', alt: 'Before', position: '50% 20%' },
    phoneHero: { src: '/images/editorial/a.jpg' },
    blocks: [
      { type: 'gallery', images: [{ src: '/images/editorial/a.jpg', width: 1, height: 1, alt: 'Before', caption: 'A caption' }, { src: '/images/editorial/c.jpg', alt: 'Another' }] },
      { type: 'p', text: 'See /images/editorial/a.jpg' },
    ],
  }

  it('takes the new one’s address, size and description, starts its crop from the centre and keeps the words around it', () => {
    expect(withPhotographReplaced(page, '/images/editorial/a.jpg', to)).toEqual({
      ...page,
      hero: { ...to, position: '50% 50%' },
      // The phone's photograph has no description of its own.
      phoneHero: { src: to.src, width: 2000, height: 1500 },
      blocks: [{ type: 'gallery', images: [{ ...to, caption: 'A caption' }, page.blocks[0]!.images![1]] }, page.blocks[1]],
    })
  })

  it('leaves a size out for a photograph that came with the shop, and is the same value where it is not used', () => {
    const next = withPhotographReplaced({ image: { src: '/a.jpg', width: 10, height: 10, alt: 'Before' } }, '/a.jpg', { src: '/images/editorial/c.jpg', alt: to.alt })
    expect(next.image).toEqual({ src: '/images/editorial/c.jpg', alt: to.alt })
    expect(withPhotographReplaced(page, '/images/editorial/z.jpg', to)).toBe(page)
  })
})
