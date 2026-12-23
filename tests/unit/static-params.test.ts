import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { atLeastOne, NO_PAGE, slugParams } from '@/lib/static-params'

/*
 * With Cache Components, a `generateStaticParams` that returns nothing fails the build. The office
 * can empty every list a route is built from (archive every product, remove every fabric, take off
 * every story), so each such route goes through `slugParams` and gets one address that answers 404.
 */

describe('static params never empty', () => {
  it('passes a list through and gives one placeholder for none', () => {
    expect(slugParams(['the-oxford-shirt', 'the-linen-shirt'])).toEqual([{ slug: 'the-oxford-shirt' }, { slug: 'the-linen-shirt' }])
    expect(slugParams([])).toEqual([{ slug: NO_PAGE }])
    expect(atLeastOne([], { side: 'women', category: 'none' })).toEqual([{ side: 'women', category: 'none' }])
    expect(atLeastOne([{ id: 1 }], { id: 0 })).toEqual([{ id: 1 }])
  })

  it('is used by every route whose addresses come from the database', () => {
    const pages: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (name === 'page.tsx') pages.push(path)
      }
    }
    walk(join(process.cwd(), 'src/app'))
    const withParams = pages.filter((path) => readFileSync(path, 'utf8').includes('generateStaticParams'))
    // Lists that can never be empty: the two sides, and each side's New in and Sale.
    const alwaysSome = new Set(['src/app/(shop)/[side]/page.tsx', 'src/app/(shop)/[side]/[category]/page.tsx'])
    const fromDatabase = withParams.map((path) => path.slice(process.cwd().length + 1)).filter((path) => !alwaysSome.has(path))
    expect(fromDatabase.sort()).toEqual([
      'src/app/(shop)/about/[slug]/page.tsx',
      'src/app/(shop)/fabrics/[slug]/page.tsx',
      'src/app/(shop)/help/[slug]/page.tsx',
      'src/app/(shop)/journal/[slug]/page.tsx',
      'src/app/(shop)/legal/[slug]/page.tsx',
      'src/app/(shop)/offers/[slug]/page.tsx',
      'src/app/(shop)/products/[slug]/page.tsx',
    ])
    for (const path of fromDatabase) {
      const source = readFileSync(join(process.cwd(), path), 'utf8')
      const body = source.slice(source.indexOf('generateStaticParams'), source.indexOf('\n}\n', source.indexOf('generateStaticParams')))
      expect(body, path).toMatch(/slugParams\(|atLeastOne\(/)
    }
  })
})
