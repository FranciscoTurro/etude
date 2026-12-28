import { dialog, type BrowserWindow } from 'electron'
import { abandonSession, discardSession } from './db/sessions'

/** The session the renderer is running right now (reported over IPC), if any. */
let activeSessionId: number | null = null
/** Little of it was done, so quitting offers not to record it. */
let offerDiscard = false

export function setActiveSession(id: number | null, askToRecord = false): void {
  activeSessionId = id
  offerDiscard = askToRecord
}

/**
 * Closing mid-session asks first. Quitting ends the session at its last log:
 * the exercise in progress and everything after it just aren't logged.
 */
export function guardCloseDuringSession(win: BrowserWindow): void {
  win.on('close', (e) => {
    if (activeSessionId === null) return
    const buttons = ['Quit', 'Keep practicing', ...(offerDiscard ? ['Quit without recording'] : [])]
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons,
      defaultId: 1,
      cancelId: 1,
      title: 'Session in progress',
      message: 'Quit in the middle of a session?',
      detail:
        "Exercises already done stay logged. The one in progress and the rest of the day won't be." +
        (offerDiscard ? ' Quitting without recording deletes the whole session.' : '')
    })
    if (choice === 1) {
      e.preventDefault()
      return
    }
    if (choice === 2) discardSession(activeSessionId)
    else abandonSession(activeSessionId)
    activeSessionId = null
  })
}
