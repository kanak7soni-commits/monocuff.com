/**
 * The services a social media address may be for, and what each link is called. Apart from the
 * settings' schemas (./settings), because the phone menu names the links and a customer's phone loads
 * none of the office's checks (tests/unit/shop-scripts.test.ts).
 */

/** As the office lists them and as customers hear each link named. */
export const SOCIAL_SERVICES = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', x: 'X', pinterest: 'Pinterest', linkedin: 'LinkedIn', other: 'Other' } as const
export type SocialService = keyof typeof SOCIAL_SERVICES

/** What a social media link is called: "Instagram", or the name given for another service. */
export function socialName(link: { service: SocialService; name: string }): string {
  return link.service === 'other' ? link.name : SOCIAL_SERVICES[link.service]
}
