import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * A rule for touch or for a wider screen counts only while no plain rule for the same thing comes after it:
 * both weigh the same, and the later one wins. The 44 px buttons of the filters were 40 px on tablets that
 * way, and the phone's summary bar showed for a moment on the checkout of a computer.
 */

const SRC = join(process.cwd(), 'src')

const sheets = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sheets(path) : name.endsWith('.css') ? [path] : []
  })

interface Declaration {
  selector: string
  property: string
  value: string
  /** The conditions round it: "@media (pointer: coarse)", or '' for a plain rule. */
  condition: string
  line: number
}

/** Every declaration of a stylesheet, in the order written. */
function declarations(css: string): Declaration[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' ')).replace(/(['"])(?:\\.|(?!\1).)*\1/g, (string) => string.replace(/[{};:]/g, '_'))
  const found: Declaration[] = []
  const around: string[] = []
  let start = 0
  for (let at = 0; at < text.length; at++) {
    const sign = text[at]
    if (sign !== '{' && sign !== '}' && sign !== ';') continue
    const words = text.slice(start, at).trim().replace(/\s+/g, ' ')
    start = at + 1
    if (sign === '{') {
      around.push(words)
      continue
    }
    const [, property, value] = /^([\w-]+)\s*:\s*(.+)$/.exec(words) ?? []
    const conditions = around.filter((one) => one.startsWith('@'))
    if (property && value && !conditions.some((one) => /^@(keyframes|font-face|supports|property)/.test(one))) {
      for (const selector of around.filter((one) => !one.startsWith('@')).join(' ').split(/,(?![^(]*\))/)) {
        found.push({ selector: selector.trim(), property, value, condition: conditions.join(' '), line: text.slice(0, at).split('\n').length })
      }
    }
    if (sign === '}') around.pop()
  }
  return found
}

/** The rules under a condition that a later plain rule of the same selector undoes. */
function undone(css: string): string[] {
  const all = declarations(css)
  return all.flatMap((under, at) => {
    if (!under.condition || under.value.includes('!important')) return []
    const later = all.slice(at + 1).find((plain) => !plain.condition && plain.selector === under.selector && plain.value !== under.value && (under.property === plain.property || under.property.startsWith(`${plain.property}-`)))
    return later ? [`line ${under.line}: ${under.selector} { ${under.property}: ${under.value} } in ${under.condition} is undone at line ${later.line} by ${later.property}: ${later.value}`] : []
  })
}

describe('the order of the rules in a stylesheet', () => {
  it('sees a rule for touch that comes before its plain rule', () => {
    expect(undone('@media (pointer: coarse) { .a, .b { height: 44px } }\n.b { height: 40px }')).toEqual(['line 1: .b { height: 44px } in @media (pointer: coarse) is undone at line 2 by height: 40px'])
    expect(undone('.b { height: 40px }\n@media (pointer: coarse) { .a, .b { height: 44px } }')).toEqual([])
    expect(undone('@media (min-width: 768px) { .a { padding-top: 40px } } .a { padding: 0 }')).toHaveLength(1)
  })

  it.each(sheets(SRC).map((path) => relative(SRC, path)))('%s', (path) => {
    expect(undone(readFileSync(join(SRC, path), 'utf8'))).toEqual([])
  })
})
