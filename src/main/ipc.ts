import { BrowserWindow, dialog, ipcMain, nativeTheme } from 'electron'
import { format } from 'date-fns'
import { writeFile } from 'fs/promises'
import { exportDb, importDb } from './db/backup'
import { practiceSummary } from './practiceSummary'
import {
  createExercise,
  daysUsingExercise,
  deleteExercise,
  duplicateExercise,
  listExercises,
  patchExercise,
  updateExercise
} from './db/exercises'
import {
  createInstrument,
  deleteInstrument,
  listInstruments,
  renameInstrument
} from './db/instruments'
import { deleteDay, listDays, saveDay } from './db/days'
import type { ExerciseInput, ExercisePatch } from '../shared/exercise'
import type { DayInput } from '../shared/day'
import { getWeekSchedule, setWeekday } from './db/week'
import type { Weekday } from '../shared/week'
import { getSettings, setSetting } from './db/settings'
import { SETTING, isTheme, type Theme } from '../shared/settings'
import {
  abandonOpenSessions,
  dayIdsDoneToday,
  discardSession,
  finishSession,
  logExercise,
  startSession,
  undoLog
} from './db/sessions'
import { setActiveSession } from './activeSession'
import { getStats } from './db/stats'
import type { ExerciseLogInput } from '../shared/session'
import {
  exerciseBpmHistory,
  getSession,
  listGraphableExercises,
  listSessionSummaries
} from './db/history'

export function registerIpc(): void {
  ipcMain.handle('instruments:list', () => listInstruments())
  ipcMain.handle('instruments:create', (_, name: string) => createInstrument(name))
  ipcMain.handle('instruments:rename', (_, id: number, name: string) => renameInstrument(id, name))
  ipcMain.handle('instruments:delete', (_, id: number) => deleteInstrument(id))
  ipcMain.handle('exercises:list', () => listExercises())
  ipcMain.handle('exercises:create', (_, input: ExerciseInput) => createExercise(input))
  ipcMain.handle('exercises:update', (_, id: number, input: ExerciseInput) =>
    updateExercise(id, input)
  )
  ipcMain.handle('exercises:patch', (_, id: number, patch: ExercisePatch) =>
    patchExercise(id, patch)
  )
  ipcMain.handle('exercises:duplicate', (_, id: number) => duplicateExercise(id))
  ipcMain.handle('exercises:daysUsing', (_, id: number) => daysUsingExercise(id))
  ipcMain.handle('exercises:delete', (_, id: number) => deleteExercise(id))

  ipcMain.handle('days:list', () => listDays())
  ipcMain.handle('days:save', (_, id: number | undefined, input: DayInput) => saveDay(id, input))
  ipcMain.handle('days:delete', (_, id: number) => deleteDay(id))

  ipcMain.handle('week:get', () => getWeekSchedule())
  ipcMain.handle('week:set', (_, weekday: Weekday, dayIds: number[]) => setWeekday(weekday, dayIds))

  ipcMain.handle('settings:getAll', () => getSettings())
  ipcMain.handle('settings:set', (_, key: string, value: string) => setSetting(key, value))
  ipcMain.handle('theme:set', (_, theme: Theme) => {
    if (!isTheme(theme)) throw new Error(`Invalid theme: ${theme}`)
    setSetting(SETTING.theme, theme)
    nativeTheme.themeSource = theme // the page follows via prefers-color-scheme
  })

  ipcMain.handle('sessions:start', (_, dayId: number) => startSession(dayId))
  ipcMain.handle('sessions:log', (_, input: ExerciseLogInput) => logExercise(input))
  ipcMain.handle('sessions:undoLog', (_, logId: number) => undoLog(logId))
  ipcMain.handle('sessions:doneToday', () => dayIdsDoneToday())
  ipcMain.handle('sessions:finish', (_, sessionId: number) => finishSession(sessionId))
  ipcMain.handle('sessions:discard', (_, sessionId: number) => discardSession(sessionId))
  ipcMain.handle('sessions:setActive', (_, sessionId: number | null, askToRecord: boolean) =>
    setActiveSession(sessionId, askToRecord)
  )

  ipcMain.handle('history:sessions', () => listSessionSummaries())
  ipcMain.handle('history:session', (_, id: number) => getSession(id))
  ipcMain.handle('history:exercises', () => listGraphableExercises())
  ipcMain.handle('history:bpm', (_, exerciseId: number) => exerciseBpmHistory(exerciseId))
  ipcMain.handle('history:stats', () => getStats())

  /** Resolves to the saved path, or null if the user cancelled. */
  ipcMain.handle('data:export', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export Etude data',
      defaultPath: `etude-backup-${format(new Date(), 'yyyy-MM-dd')}.etude`,
      filters: [{ name: 'Etude backup', extensions: ['etude'] }]
    })
    if (canceled || !filePath) return null
    exportDb(filePath)
    return filePath
  })

  /** The practice summary (Markdown) for pasting into an AI chat. */
  ipcMain.handle('data:summary', () => practiceSummary())

  /** Saves the practice summary as a .md. Resolves to the saved path, or null if cancelled. */
  ipcMain.handle('data:saveSummary', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save practice summary',
      defaultPath: `etude-practice-${format(new Date(), 'yyyy-MM-dd')}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    })
    if (canceled || !filePath) return null
    await writeFile(filePath, practiceSummary(), 'utf8')
    return filePath
  })

  /** Replaces ALL data with the chosen backup. Resolves to false if the user cancelled. */
  ipcMain.handle('data:import', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Import Etude data',
      properties: ['openFile'],
      filters: [
        { name: 'Etude backup', extensions: ['etude', 'db'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    if (canceled || !filePaths[0]) return false
    importDb(filePaths[0])
    setActiveSession(null) // it belonged to the data that was just replaced
    abandonOpenSessions() // a backup made mid-session carries that session still open
    const theme = getSettings()[SETTING.theme]
    nativeTheme.themeSource = isTheme(theme) ? theme : 'system'
    return true
  })
}
