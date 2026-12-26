/**
 * The bag, the wishlist and a sign-in are found again by a cookie. In a browser that is set to keep none, "Added to your bag"
 * would be followed by an empty bag, and a code just sent would have expired. So the browser is asked before anything is sent:
 *
 *   const refusal = withoutCookies('keep your bag')
 *   if (refusal) return setRefusal(refusal)
 */
export const withoutCookies = (purpose: string): string | undefined =>
  navigator.cookieEnabled ? undefined : `Your browser does not allow cookies, which are needed to ${purpose}. Please allow cookies for this website and try again.`
