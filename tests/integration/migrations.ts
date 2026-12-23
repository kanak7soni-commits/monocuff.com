import { readdirSync, readFileSync } from 'node:fs'

/** A migration's file by its name ("return_words"), whatever its number. */
export function migrationNamed(name: string): string {
  const file = readdirSync('drizzle').find((one) => one.endsWith(`_${name}.sql`))
  if (!file) throw new Error(`No migration is named ${name}`)
  return file.replace('.sql', '')
}

/** The statements of a migration's file, one by one, as scripts/migrate.ts runs them. */
export function statementsOf(file: string): string[] {
  return readFileSync(`drizzle/${file}.sql`, 'utf8').split('--> statement-breakpoint')
}
