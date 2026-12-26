/** A mobile number or email address an account had before (`users.former_contacts`). */
export interface FormerContact {
  /** E.164, or lower case. */
  contact: string
  /** When it was changed (ISO). An order placed with it later is somebody else's: a number is given to another person in time. */
  until: string
  /** The customer signed in with it, so orders placed with it until then without signing in are theirs. An address that was only typed brings none. */
  signedIn: boolean
}

interface Contacts {
  mobile: string | null
  email: string | null
}

/**
 * What an account had before, once its mobile number and email address are changed to `next`: each
 * number and address once, with the time it was last theirs, and none that it has again.
 */
export function formerContactsAfter(was: Contacts & { emailVerifiedAt: Date | null; formerContacts: readonly FormerContact[] }, next: Contacts, at: Date): FormerContact[] {
  const until = at.toISOString()
  const had = [
    ...(was.mobile ? [{ contact: was.mobile, until, signedIn: true }] : []),
    ...(was.email ? [{ contact: was.email.toLowerCase(), until, signedIn: was.emailVerifiedAt !== null }] : []),
  ]
  const now = [next.mobile, next.email?.toLowerCase()]
  const left = had.filter((c) => !now.includes(c.contact))
  return [...was.formerContacts.filter((c) => !now.includes(c.contact) && !left.some((l) => l.contact === c.contact)), ...left]
}

/** Which of the two an account has changed after that moment: the one it has is then newer than what was typed for an order. */
export function contactsChangedAfter(formerContacts: readonly FormerContact[], moment: Date): { mobile: boolean; email: boolean } {
  const since = formerContacts.filter(({ until }) => new Date(until) > moment).map(({ contact }) => contact.includes('@'))
  return { mobile: since.includes(false), email: since.includes(true) }
}
