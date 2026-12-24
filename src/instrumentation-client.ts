import { keepFocus } from '@/ui/keep-focus'
import { setOut } from '@/ui/leaving'
import { steadyPress } from '@/ui/steady-press'
import { followTranslator } from '@/ui/translated-page'

followTranslator()
keepFocus()
steadyPress()

/** Called by the framework as the router sets out for another page. */
export const onRouterTransitionStart = setOut
