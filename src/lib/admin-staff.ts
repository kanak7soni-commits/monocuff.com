/**
 * The rules for staff accounts in the office (ADMIN.md, screen 9) and how their changes read in
 * the audit trail. Pure: the server (src/server/admin/staff.ts) checks these inside the
 * transaction, with the owners' rows locked; the pages use them to say beforehand what is not
 * possible. Unit-tested.
 */

export type StaffRoleName = 'owner' | 'manager' | 'assistant'

const ROLE_WORDS: Record<StaffRoleName, string> = { owner: 'an owner', manager: 'a manager', assistant: 'an assistant' }

/** "an owner", "a manager", "an assistant". */
export function roleWithArticle(role: string): string {
  return ROLE_WORDS[role as StaffRoleName] ?? `a ${role}`
}

export interface StaffSnapshot {
  id: string
  name: string
  role: StaffRoleName
  active: boolean
}

/** What Edit staff member was opened with, sent back with it: details changed since are not written over by an old page. */
export const staffSeen = (member: { name: string; email: string }) => `${member.name}\n${member.email}`

export type StaffChange = { kind: 'role'; to: StaffRoleName } | { kind: 'deactivate' } | { kind: 'reactivate' } | { kind: 'reset' }

/**
 * Why the owner `actorId` may not make `change` to `target`, in a sentence, or null when they may.
 * `activeOwners` are the ids of every active owner (the target included, if they are one).
 *
 * - Nobody changes their own role, deactivates themselves or resets their own password here, so
 *   an owner can never lock themselves out (their own password is changed on Change password).
 * - The last active owner is never demoted or deactivated: someone must always be able to manage staff.
 */
export function staffChangeProblem(actorId: string, target: StaffSnapshot, change: StaffChange, activeOwners: readonly string[]): string | null {
  const self = target.id === actorId
  const lastOwner = target.active && target.role === 'owner' && activeOwners.filter((id) => id !== target.id).length === 0
  switch (change.kind) {
    case 'role':
      if (self) return 'You cannot change your own role. Please ask another owner.'
      if (target.role === change.to) return `${target.name} is already ${roleWithArticle(change.to)}.`
      if (lastOwner && change.to !== 'owner') return `${target.name} is the only active owner. Assign another owner first.`
      return null
    case 'deactivate':
      if (self) return 'You cannot deactivate your own account. Please ask another owner.'
      if (!target.active) return `${target.name} is already deactivated.`
      if (lastOwner) return `${target.name} is the only active owner. Assign another owner first.`
      return null
    case 'reactivate':
      if (target.active) return `${target.name} is already active.`
      return null
    case 'reset':
      if (self) return 'To change your own password, use Change password.'
      if (!target.active) return `${target.name} is deactivated. Reactivate the account instead, which also creates a temporary password.`
      return null
  }
}

const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/OPR\//, 'Opera'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]
const SYSTEMS: readonly (readonly [RegExp, string])[] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'Mac'],
  [/CrOS/, 'Chromebook'],
  [/Linux/, 'Linux'],
]

/** "Chrome on Windows", from what the browser says of itself; "Unknown browser" when it says nothing known. */
export function browserName(userAgent: string | null): string {
  const named = (list: typeof BROWSERS) => list.find(([pattern]) => pattern.test(userAgent ?? ''))?.[1]
  const browser = named(BROWSERS)
  const system = named(SYSTEMS)
  return browser && system ? `${browser} on ${system}` : (browser ?? system ?? 'Unknown browser')
}

/** "1 device", "2 devices". */
function devices(n: number): string {
  return `${n} ${n === 1 ? 'device' : 'devices'}`
}

/**
 * A line of detail for an audit entry about a staff account, in words ("From manager to owner.",
 * "Signed out of 2 devices."); null when the entry's label says it all.
 */
export function staffAuditDetail(action: string, detail: Record<string, unknown>): string | null {
  const ended = typeof detail.sessionsEnded === 'number' && detail.sessionsEnded > 0 ? `Signed out of ${devices(detail.sessionsEnded)}.` : null
  switch (action) {
    case 'staff.created':
      return typeof detail.role === 'string' ? `Added as ${roleWithArticle(detail.role)}, with a temporary password.` : null
    case 'staff.role_changed':
      return typeof detail.from === 'string' && typeof detail.to === 'string' ? `From ${detail.from} to ${detail.to}.` : null
    case 'staff.updated':
      return [
        typeof detail.nameTo === 'string' ? `Name from ${String(detail.nameFrom)} to ${detail.nameTo}.` : null,
        typeof detail.emailTo === 'string' ? `Email address from ${String(detail.emailFrom)} to ${detail.emailTo}.` : null,
      ]
        .filter(Boolean)
        .join(' ')
    case 'staff.signed_out':
      return typeof detail.browser === 'string' ? `${detail.browser}.` : null
    case 'staff.deactivated':
      return ended
    case 'staff.reactivated':
      return 'Temporary password issued.'
    case 'staff.password_reset':
      return ['Temporary password issued.', ended].filter(Boolean).join(' ')
    default:
      return null
  }
}

/** Where an audit entry's subject is in the office ("/admin/orders/SF-0421"); null when it has no page. */
export function auditSubjectHref(entity: string, entityId: string): string | null {
  const id = encodeURIComponent(entityId)
  switch (entity) {
    case 'order':
      return `/admin/orders/${id}`
    case 'return':
      return `/admin/returns/${id}`
    case 'product':
      return `/admin/products/${id}`
    case 'variant':
      return `/admin/stock/${id}`
    case 'staff':
      return `/admin/staff/${id}`
    default:
      return null
  }
}
