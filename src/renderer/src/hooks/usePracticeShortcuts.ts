import { useEffect, useRef } from 'react'

const isSpace = (e: KeyboardEvent): boolean =>
  e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey

const isUndo = (e: KeyboardEvent): boolean =>
  e.code === 'KeyZ' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !e.repeat

/** Keys that belong to something else: a text field, or an open dialog, menu or dropdown. */
function ignored(e: KeyboardEvent): boolean {
  // Sliders and switches stay focused after use, and Space must still pause then.
  const typing = 'input:not([type="range"], [type="checkbox"]), textarea, select'
  const target = e.target as HTMLElement | null
  if (target?.closest(`${typing}, [contenteditable="true"]`)) return true
  // Dropdowns stay in the page, hidden, once they've been opened.
  const popups = document.querySelectorAll(
    '[role="dialog"], [role="alertdialog"], [role="listbox"]'
  )
  return [...popups].some((p) => p.checkVisibility())
}

/** Space plays and pauses, Ctrl+Z takes back the last Finish/Skip. */
export function usePracticeShortcuts(opts: {
  enabled: boolean
  onSpace: () => void
  onUndo: () => void
}): void {
  const { enabled } = opts
  const latest = useRef(opts)
  latest.current = opts

  useEffect(() => {
    if (!enabled) return
    const down = (e: KeyboardEvent): void => {
      if (ignored(e)) return
      if (isUndo(e)) {
        e.preventDefault()
        latest.current.onUndo()
      } else if (isSpace(e)) {
        e.preventDefault() // otherwise it also "clicks" whichever button has focus
        if (!e.repeat) latest.current.onSpace()
      }
    }
    const up = (e: KeyboardEvent): void => {
      if (isSpace(e) && !ignored(e)) e.preventDefault()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
    }
  }, [enabled])
}
