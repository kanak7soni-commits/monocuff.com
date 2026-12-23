import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * The package scripts the README gives hosts and developers: each one runs. A host sets its variables
 * in its own environment, with no .env.local, so no script may require that file; and every script
 * file a command names exists.
 */

const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> }

describe('package scripts', () => {
  it('read .env.local only when it exists', () => {
    for (const [name, command] of Object.entries(pkg.scripts)) {
      expect(command, name).not.toMatch(/--env-file=/)
    }
    expect(pkg.scripts['db:migrate']).toContain('--env-file-if-exists=.env.local')
  })

  it('name only script files that exist', () => {
    for (const [name, command] of Object.entries(pkg.scripts)) {
      for (const [file] of command.matchAll(/(?:scripts|tests)\/[\w/.-]+\.ts/g)) {
        expect(existsSync(join(process.cwd(), file)), `${name}: ${file}`).toBe(true)
      }
    }
  })

  it('build the shop for its browser tests as it sells: men only, with no side stored for the build', () => {
    // The shop sells men's clothing only (STITCHFORD.md §3), so the second job that built it with a side
    // turned off is gone, and no script may bring that state back.
    expect(pkg.scripts['test:e2e:sides-build']).toBeUndefined()
    expect(Object.values(pkg.scripts).join('\n')).not.toMatch(/E2E_SIDES_STORED/)
  })
})
