/**
 * Creates a staff account for the office (/admin), or gives an existing account a new password
 * (the way back in for an owner who has forgotten theirs, when no other owner can reset it).
 *
 *   npm run admin:create -- --email priya@example.in --name "Priya Nair" --role owner
 *   npm run admin:create -- --email priya@example.in --reset-password
 *
 * In a terminal it asks for the password twice, without showing it. Leave it empty (or pass
 * --generate, or run it without a terminal) for a temporary password: it is printed once, and the
 * staff member chooses their own the first time they sign in. Every other session of the account
 * ends when its password is reset. Against another database: DATABASE_URL=… npx tsx scripts/admin-create.ts …
 */

import { parseArgs } from 'node:util'
import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { directDatabaseUrl, driverUrl, isPooledUrl, MISSING_DATABASE_URL } from '../src/lib/hosting'
import { hashPassword } from '../src/lib/password'
import { generateStaffPassword, staffEmailSchema, staffNameSchema, staffPasswordSchema, staffRoleSchema } from '../src/lib/staff-account'
import * as s from '../src/server/db/schema'

const USAGE = `Usage:
  npm run admin:create -- --email <address> --name "<full name>" --role owner|manager|assistant [--generate]
  npm run admin:create -- --email <address> --reset-password [--generate]`

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`)
  process.exit(1)
}

const { values } = (() => {
  try {
    return parseArgs({
      options: {
        email: { type: 'string' },
        name: { type: 'string' },
        role: { type: 'string' },
        'reset-password': { type: 'boolean', default: false },
        generate: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      strict: true,
    })
  } catch (error) {
    fail((error as Error).message)
  }
})()

if (values.help) {
  console.log(USAGE)
  process.exit(0)
}

const email = staffEmailSchema.safeParse(values.email ?? '')
if (!email.success) fail(`--email: ${email.error.issues[0]!.message}`)
const resetting = values['reset-password']
const name = resetting ? null : staffNameSchema.safeParse(values.name ?? '')
if (name && !name.success) fail(`--name: ${name.error.issues[0]!.message}`)
const role = resetting ? null : staffRoleSchema.safeParse(values.role ?? '')
if (role && !role.success) fail('--role: choose owner, manager or assistant.')

/** Reads a line from the terminal without showing what is typed. */
function askHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = process.stdin
    process.stdout.write(prompt)
    input.setRawMode(true)
    input.resume()
    input.setEncoding('utf8')
    let typed = ''
    const finish = (error?: Error) => {
      input.off('data', onData)
      input.setRawMode(false)
      input.pause()
      process.stdout.write('\n')
      if (error) reject(error)
      else resolve(typed)
    }
    function onData(chunk: string) {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return finish()
        if (char === '\u0003' || char === '\u0004') return finish(new Error('Cancelled.'))
        if (char === '\u007f' || char === '\b') typed = typed.slice(0, -1)
        else if (char >= ' ') typed += char
      }
    }
    input.on('data', onData)
  })
}

/** The password typed twice in a terminal, or a temporary one (`temporary: true`). */
async function choosePassword(): Promise<{ password: string; temporary: boolean }> {
  if (values.generate || !process.stdin.isTTY) return { password: generateStaffPassword(), temporary: true }
  for (;;) {
    const first = await askHidden('Password (leave empty for a temporary one): ')
    if (!first) return { password: generateStaffPassword(), temporary: true }
    const checked = staffPasswordSchema.safeParse(first)
    if (!checked.success) {
      console.error(checked.error.issues[0]!.message)
      continue
    }
    const again = await askHidden('The same password again: ')
    if (again === first) return { password: first, temporary: false }
    console.error('The two passwords are not the same. Please try again.')
  }
}

const url = directDatabaseUrl()
if (!url) fail(MISSING_DATABASE_URL)
const client = postgres(driverUrl(url), { max: 1, prepare: !isPooledUrl(url) })
const db = drizzle(client, { schema: s, casing: 'snake_case' })

try {
  const [existing] = await db.select().from(s.staff).where(eq(s.staff.email, email.data)).limit(1)
  if (resetting && !existing) fail(`No staff account has the email address ${email.data}.`)
  if (!resetting && existing) fail(`${email.data} already has a staff account (${existing.name}, ${existing.role}). To give it a new password, add --reset-password.`)

  const { password, temporary } = await choosePassword()
  const passwordHash = await hashPassword(password)

  if (existing) {
    await db.transaction(async (tx) => {
      await tx.update(s.staff).set({ passwordHash, mustChangePassword: temporary, updatedAt: sql`now()` }).where(eq(s.staff.id, existing.id))
      const ended = await tx.delete(s.staffSessions).where(eq(s.staffSessions.staffId, existing.id)).returning({ id: s.staffSessions.id })
      await tx.insert(s.staffActions).values({
        staffId: existing.id,
        action: 'staff.password_reset',
        entity: 'staff',
        entityId: existing.id,
        detail: { via: 'admin:create', temporary, sessionsEnded: ended.length },
      })
    })
    console.log(`New password set for ${existing.name} (${existing.email}). Their other sessions have ended.`)
    if (!existing.active) console.log('This account is deactivated: an owner must reactivate it from Staff before it can sign in.')
  } else {
    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(s.staff)
        .values({ email: email.data, name: name!.data!, role: role!.data!, passwordHash, mustChangePassword: temporary })
        .returning({ id: s.staff.id })
      await tx.insert(s.staffActions).values({
        staffId: created!.id,
        action: 'staff.created',
        entity: 'staff',
        entityId: created!.id,
        detail: { via: 'admin:create', role: role!.data!, temporary },
      })
    })
    console.log(`Created ${name!.data!} (${email.data}), ${role!.data!}.`)
  }

  if (temporary) {
    console.log(`\nTemporary password, shown only now:\n\n  ${password}\n`)
    console.log('Give it to them in person or by phone. They choose their own the first time they sign in at /admin/sign-in.')
  } else {
    console.log('They can sign in at /admin/sign-in.')
  }
} finally {
  await client.end()
}
