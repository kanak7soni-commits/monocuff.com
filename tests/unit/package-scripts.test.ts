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

  it('give the second e2e job (a build made with Men off) a command of its own', () => {
    expect(pkg.scripts['test:e2e:sides-build']).toMatch(/^E2E_SIDES_STORED=women .*playwright test tests\/e2e\/sides-build\.spec\.ts/)
  })
})
