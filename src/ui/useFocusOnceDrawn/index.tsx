'use client'

import { useCallback, useEffect, useState } from 'react'

type Find = () => HTMLElement | null | undefined

/**
 * Moves the focus to what a change has just drawn: the message that says what was done, a row in place of its
 * form. Call what it returns beside the state that changes (`setNotice(…); focus(() => noticeRef.current)`): React
 * draws both together and moves the focus once they are on the page. A frame asked for instead
 * (`requestAnimationFrame`) can come before the drawing, and the focus is then lost with the row that held it.
 */
export function useFocusOnceDrawn(): (find: Find) => void {
  const [wanted, want] = useState<{ find: Find } | null>(null)
  useEffect(() => {
    wanted?.find()?.focus()
  }, [wanted])
  return useCallback((find: Find) => want({ find }), [])
}
