import 'server-only'

import type { AdminFailure } from '@/lib/admin-result'
import { expressOffered, isRemote, pinListed } from '@/lib/delivery'
import { codAtPin } from '@/lib/pay-methods'
import { shopRules } from '@/lib/shop-rules'
import type { SiteSettings } from '@/lib/site/settings'
import { lookupPinCode, type PinCodeInfo } from '../pincode'
import { fieldProblem } from './order-step'

/**
 * Whether an order can go to an address staff type, by the rules checkout follows: the PIN code is
 * known, is in the state given and is one the shop delivers to, express goes there, and cash on
 * delivery is offered there. A problem comes back beside its field (`pin`, `stateCode`,
 * `deliveryMethod`, `payment`).
 */
export async function checkDestination(
  input: { pin: string; stateCode: string; express: boolean; cashOnDelivery: boolean },
  settings: SiteSettings,
): Promise<{ ok: true; place: PinCodeInfo; remote: boolean } | AdminFailure> {
  const rules = shopRules(settings)
  const place = await lookupPinCode(input.pin)
  if (!place) return fieldProblem('pin', 'We could not find this PIN code. Check it, or add it in Settings, Delivery.')
  if (place.state.code !== input.stateCode) return fieldProblem('stateCode', `PIN code ${place.pin} is in ${place.state.name}.`)
  if (pinListed(place.pin, rules.notServed)) return fieldProblem('pin', `The shop does not deliver to PIN code ${place.pin} (Settings, Delivery).`)
  if (input.express && !expressOffered(place.pin, rules)) return fieldProblem('deliveryMethod', `Express delivery is not available for PIN code ${place.pin}.`)
  if (input.cashOnDelivery && !codAtPin(place.pin, rules.codExcludedPins)) return fieldProblem('payment', `Cash on delivery is not available for PIN code ${place.pin} (Settings, Policies).`)
  return { ok: true, place, remote: isRemote(place.pin, rules) }
}
