import { goOnAfterUpdate, settingOut } from '@/ui/after-update'
import { keepFocus } from '@/ui/keep-focus'
import { setOut } from '@/ui/leaving'
import { steadyPress } from '@/ui/steady-press'
import { followTranslator } from '@/ui/translated-page'

goOnAfterUpdate()
followTranslator()
keepFocus()
steadyPress()

/** Called by the framework as the router sets out for another page. */
export function onRouterTransitionStart(address: string) {
  settingOut(address)
  setOut()
}
