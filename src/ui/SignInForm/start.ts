/**
 * The number or address the sign-in page opens with, when the page before it knows it: "Create an account" on
 * the order confirmation. Held in memory for that one visit. It is never put in the page's address, which the
 * browser keeps in its history, nor in the browser's storage.
 */

export interface SignInStart {
  way: 'mobile' | 'email'
  address: string
}

/**
 * What a guest opens an account with after an order: its mobile number while codes are sent by SMS, else its
 * email address (STITCHFORD.md §4.7). Null for an order without an address a code could go to.
 */
export function signInFor(order: { mobile: string; email: string }, smsSent: boolean): SignInStart | null {
  if (smsSent) return { way: 'mobile', address: order.mobile }
  return order.email ? { way: 'email', address: order.email } : null
}

let start: SignInStart | null = null

export function startSignInWith(given: SignInStart): void {
  start = given
}

/** What the page opens with, once: the next visit starts empty. */
export function takeSignInStart(): SignInStart | null {
  const given = start
  start = null
  return given
}
