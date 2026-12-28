import { contextBridge, ipcRenderer } from 'electron'
import type { Exercise, ExerciseInput, ExercisePatch } from '../shared/exercise'
import type { Instrument } from '../shared/instrument'
import type { Day, DayInput } from '../shared/day'
import type { Weekday, WeekScheduleEntry } from '../shared/week'
import type { Settings, Theme } from '../shared/settings'
import type { ExerciseLogInput } from '../shared/session'
import type { BpmPoint, GraphableExercise, HistorySession, SessionSummary } from '../shared/history'
import type { Stats } from '../shared/stats'

// Custom APIs for renderer
const api = {
  instruments: {
    list: (): Promise<Instrument[]> => ipcRenderer.invoke('instruments:list'),
    create: (name: string): Promise<void> => ipcRenderer.invoke('instruments:create', name),
    rename: (id: number, name: string): Promise<void> =>
      ipcRenderer.invoke('instruments:rename', id, name),
    /** Rejects if exercises still use it. */
    delete: (id: number): Promise<void> => ipcRenderer.invoke('instruments:delete', id)
  },
  exercises: {
    list: (): Promise<Exercise[]> => ipcRenderer.invoke('exercises:list'),
    create: (input: ExerciseInput): Promise<Exercise> =>
      ipcRenderer.invoke('exercises:create', input),
    update: (id: number, input: ExerciseInput): Promise<Exercise> =>
      ipcRenderer.invoke('exercises:update', id, input),
    /** Just observations and/or BPM (edited from the practice screen). */
    patch: (id: number, patch: ExercisePatch): Promise<Exercise> =>
      ipcRenderer.invoke('exercises:patch', id, patch),
    duplicate: (id: number): Promise<Exercise> => ipcRenderer.invoke('exercises:duplicate', id),
    daysUsing: (id: number): Promise<string[]> => ipcRenderer.invoke('exercises:daysUsing', id),
    delete: (id: number): Promise<void> => ipcRenderer.invoke('exercises:delete', id)
  },
  days: {
    list: (): Promise<Day[]> => ipcRenderer.invoke('days:list'),
    /** Omit id to create. Resolves to the day's id. */
    save: (id: number | undefined, input: DayInput): Promise<number> =>
      ipcRenderer.invoke('days:save', id, input),
    delete: (id: number): Promise<void> => ipcRenderer.invoke('days:delete', id)
  },
  week: {
    get: (): Promise<WeekScheduleEntry[]> => ipcRenderer.invoke('week:get'),
    /** The weekday's blocks, in order. Empty = rest day. */
    set: (weekday: Weekday, dayIds: number[]): Promise<void> =>
      ipcRenderer.invoke('week:set', weekday, dayIds)
  },
  settings: {
    getAll: (): Promise<Settings> => ipcRenderer.invoke('settings:getAll'),
    set: (key: string, value: string): Promise<void> =>
      ipcRenderer.invoke('settings:set', key, value),
    setTheme: (theme: Theme): Promise<void> => ipcRenderer.invoke('theme:set', theme)
  },
  sessions: {
    /** Resolves to the new session id. */
    start: (dayId: number): Promise<number> => ipcRenderer.invoke('sessions:start', dayId),
    /** Resolves to the log's id. */
    log: (input: ExerciseLogInput): Promise<number> => ipcRenderer.invoke('sessions:log', input),
    /** Takes back the session's latest log and reopens the session. */
    undoLog: (logId: number): Promise<void> => ipcRenderer.invoke('sessions:undoLog', logId),
    finish: (sessionId: number): Promise<void> => ipcRenderer.invoke('sessions:finish', sessionId),
    /** Deletes a session and everything logged in it. */
    discard: (sessionId: number): Promise<void> =>
      ipcRenderer.invoke('sessions:discard', sessionId),
    /** Days practiced today, one entry per session, in order. */
    doneToday: (): Promise<number[]> => ipcRenderer.invoke('sessions:doneToday'),
    /** Tells main which session is running, so closing the window can ask first. */
    setActive: (sessionId: number | null, askToRecord: boolean): Promise<void> =>
      ipcRenderer.invoke('sessions:setActive', sessionId, askToRecord)
  },
  history: {
    /** Every session, newest first, without logs. */
    sessions: (): Promise<SessionSummary[]> => ipcRenderer.invoke('history:sessions'),
    session: (id: number): Promise<HistorySession | null> =>
      ipcRenderer.invoke('history:session', id),
    exercises: (): Promise<GraphableExercise[]> => ipcRenderer.invoke('history:exercises'),
    bpm: (exerciseId: number): Promise<BpmPoint[]> => ipcRenderer.invoke('history:bpm', exerciseId),
    stats: (): Promise<Stats> => ipcRenderer.invoke('history:stats')
  },
  data: {
    /** Saves a full backup. Resolves to its path, or null if cancelled. */
    export: (): Promise<string | null> => ipcRenderer.invoke('data:export'),
    /** The week and the last four weeks as Markdown, for pasting into an AI chat. */
    summary: (): Promise<string> => ipcRenderer.invoke('data:summary'),
    /** Saves that summary as a .md. Resolves to its path, or null if cancelled. */
    saveSummary: (): Promise<string | null> => ipcRenderer.invoke('data:saveSummary'),
    /** Replaces all data with a backup. Resolves to false if cancelled. */
    import: (): Promise<boolean> => ipcRenderer.invoke('data:import')
  }
}

export type Api = typeof api

// Only this typed API reaches the page: no raw ipcRenderer, no process.env.
contextBridge.exposeInMainWorld('api', api)
