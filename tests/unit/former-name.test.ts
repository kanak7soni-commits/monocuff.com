/**
 * The shop was called monocuff until 21 December 2026 and is Stitchford from then on (STITCHFORD.md
 * §1). No file of the shop says the old name: not a page, an email, a comment, an icon or a test.
 * The exceptions explain or carry out the change: the migrations, the guard's own rule and tests,
 * and the one paragraph of the spec that records it.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FORMER_NAME } from '../voice'

const ROOT = join(__dirname, '..', '..')
const EXPLAINS_THE_CHANGE = [
  /^drizzle\//,
  /^tests\/(voice|unit\/former-name\.test|integration\/former-name\.test)\.ts$/,
  /^design\/STITCHFORD\.md$/,
]

/** Every text file git would commit, tracked or new. */
function textFiles(): string[] {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: ROOT, maxBuffer: 1 << 26 }).toString()
  return [...new Set(listed.split('\0'))].filter((file) => file && !/\.(png|jpe?g|webp|avif|ico|woff2?)$/i.test(file))
}

describe('the former name', () => {
  it('is in no file but the ones that explain the change', () => {
    const says = textFiles().filter((file) => {
      if (EXPLAINS_THE_CHANGE.some((pattern) => pattern.test(file))) return false
      try {
        return FORMER_NAME.test(file) || FORMER_NAME.test(readFileSync(join(ROOT, file), 'utf8'))
      } catch {
        return false // Deleted in the working tree.
      }
    })
    expect(says).toEqual([])
  })

  it('is in one paragraph of the spec, where the change is recorded', () => {
    const paragraphs = readFileSync(join(ROOT, 'design', 'STITCHFORD.md'), 'utf8').split(/\n\s*\n/)
    expect(paragraphs.filter((p) => FORMER_NAME.test(p))).toHaveLength(1)
  })
})
