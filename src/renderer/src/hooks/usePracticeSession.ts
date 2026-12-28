import { useEffect, useMemo, useRef, useState } from 'react'
import {
  countOf,
  mostlyUndone,
  NOT_STARTED,
  preselected,
  queuedAt,
  slotFor,
  type Run,
  type SessionState
} from '@/components/practice/practiceState'
import { errorText } from '@/lib/errors'
import { playFinishChime } from '@/lib/sounds'
import type { PracticeDays } from './usePracticeDays'
import type { SettingsStore } from './useSettingsStore'
import type { Day, Slot, SlotExercise } from '../../../shared/day'
import { isValidBpm, type Exercise } from '../../../shared/exercise'
import type { Instrument } from '../../../shared/instrument'
import { SONG_PLAYING_ID, SONG_PLAYING_NAME, type LogStatus } from '../../../shared/session'
import { SETTING } from '../../../shared/settings'

export interface PracticeSession extends SessionState {
  /** Started and not complete yet */
  live: boolean
  /** The day being practiced (or queued), swaps included */
  day: Day | null
  /** The current slot and what's picked in it; undefined once the day is complete */
  slot: Slot | undefined
  picked: SlotExercise | undefined
  /** The exercise's BPM as typed, maybe mid-edit; '' = it has none */
  bpmValue: string
  completed: number
  skipped: number
  /** So little was done that it's worth asking whether to record it */
  mostlyUndone: boolean

  /** What a slot shows: what was played, else what's picked or preselected */
  choiceFor: (i: number, slot: Slot) => SlotExercise
  /** What a slot is played on */
  instrumentFor: (i: number, slot: Slot) => number | null
  /** The slot as saved, if something else is being played in it */
  swappedFrom: (i: number) => Slot | null

  play: () => Promise<void>
  togglePause: () => void
  toggleMetronome: () => void
  /** Another alternative, or another song, for the current slot */
  pick: (exerciseId: number) => void
  setBpmText: (text: string) => void
  setSongInstrument: (id: number) => void
  /** Plays something else in a slot that isn't logged yet, just this time. null = the original. */
  swap: (i: number, exercise: Exercise | null) => void
  /** Logs the current slot and queues the next one (or finishes the session) */
  log: (status: LogStatus, elapsedMs: number) => Promise<void>
  /** Takes back the last Finish/Skip: deletes its log and returns to that exercise */
  undo: () => Promise<void>
  /**
   * Back to the queue. `next` picks what's queued (default: follow today's suggestions).
   * `discard` deletes the session instead of recording it.
   */
  end: (next?: number | null, discard?: boolean) => Promise<void>
  /** Queues a day: before starting, or once a session is complete */
  chooseDay: (id: number | null) => void
  /** Keeps a day completed mostly by skipping */
  keepRecorded: () => void
  /** Observations / starting BPM saved from this screen: shown at once, even mid-session */
  applyExerciseEdit: (updated: Exercise) => void
  /** Makes the tempo being played the exercise's starting BPM; undefined = nothing to save */
  saveStartBpm: (() => Promise<void>) | undefined
}

/** A practice session, from queueing a day to recording it. */
export function usePracticeSession(opts: {
  days: PracticeDays
  exercises: Exercise[] | null
  instruments: Instrument[]
  settings: SettingsStore
  /** Something saved changed: exercises, or what counts as practiced */
  onChanged: () => void
}): PracticeSession {
  const { days, exercises, instruments, settings, onChanged } = opts
  const [state, setState] = useState<SessionState>(NOT_STARTED)
  const update = (patch: Partial<SessionState>): void => setState((s) => ({ ...s, ...patch }))
  const { run, index, phase, results, swaps } = state

  // ---- the day, with its swaps ----
  const preset = run?.day ?? days.selected
  const day = useMemo(
    () => preset && { ...preset, slots: preset.slots.map((s, i) => swaps[i]?.slot ?? s) },
    [preset, swaps]
  )
  // Before starting, the day can still change under the swaps: another day or other slots
  // drop them, and edited (or deleted) exercises are picked up.
  const started = run !== null
  const structure = days.selected && structureOf(days.selected)
  useEffect(() => {
    if (!started) update({ swaps: {} })
  }, [structure, started])
  useEffect(() => {
    if (started || !exercises) return
    setState((s) => ({
      ...s,
      swaps: Object.fromEntries(
        Object.entries(s.swaps).flatMap(([i, swap]) => {
          const e = exercises.find((x) => x.id === swap.slot.preselectedId)
          return e ? [[i, { ...swap, slot: slotFor(e, exercises) }]] : []
        })
      )
    }))
  }, [exercises, started])

  // ---- the current slot ----
  const slot = phase === 'done' ? undefined : day?.slots[index]
  const picked = slot
    ? (slot.exercises.find((e) => e.id === state.pickedId) ?? preselected(slot))
    : undefined
  const bpmValue = state.bpmText ?? (picked?.bpm != null ? String(picked.bpm) : '')
  const typedBpm = Number(bpmValue)

  function choiceFor(i: number, s: Slot): SlotExercise {
    return (
      s.exercises.find((e) => e.id === results[i]?.exerciseId) ??
      (i === index && picked ? picked : preselected(s))
    )
  }

  // Songs aren't tied to an instrument: you say what you're playing one on when it comes up.
  // It starts on whatever the last song was played on.
  function instrumentFor(i: number, s: Slot): number | null {
    const song = [swaps[i]?.songInstrumentId, settings.number(SETTING.songInstrumentId)]
    return (
      choiceFor(i, s).instrumentId ??
      song.find((id) => instruments.some((x) => x.id === id)) ??
      instruments[0]?.id ??
      null
    )
  }

  function setSongInstrument(id: number): void {
    setState((s) => {
      const swap = s.swaps[index]
      if (!swap) return s
      return { ...s, swaps: { ...s.swaps, [index]: { ...swap, songInstrumentId: id } } }
    })
    settings.set(SETTING.songInstrumentId, id)
  }

  // ---- actions ----
  /** Only one save at a time. */
  const busy = useRef(false)

  async function ensureRun(): Promise<Run> {
    if (run) return run
    if (!days.selected) throw new Error('No day selected')
    const sessionId = await window.api.sessions.start(days.selected.id)
    const next = { sessionId, day: days.selected, startedAt: performance.now() }
    update({ run: next })
    return next
  }

  async function play(): Promise<void> {
    if (!slot || busy.current) return
    busy.current = true
    try {
      await ensureRun()
      update({
        phase: 'running',
        clockStart: { ms: 0 },
        paused: false,
        metronomeOn: true,
        lastLog: null, // starting the next one is moving on
        error: null
      })
    } catch (err) {
      update({ error: `Couldn't start the session: ${errorText(err)}` })
    } finally {
      busy.current = false
    }
  }

  function swap(i: number, exercise: Exercise | null): void {
    if (busy.current || results[i] || !day) return
    const songInstrumentId = instrumentFor(i, day.slots[i])
    setState((s) => {
      const next = { ...s.swaps }
      if (exercise) next[i] = { slot: slotFor(exercise, exercises ?? []), songInstrumentId }
      else delete next[i]
      // Whatever was in progress there is dropped, not logged.
      return { ...s, swaps: next, ...(i === index && queuedAt(i)) }
    })
  }

  async function log(status: LogStatus, elapsedMs: number): Promise<void> {
    if (!slot || !picked || busy.current) return
    busy.current = true
    try {
      const r = await ensureRun()
      const completed = status === 'completed'
      // Completing logs what was played; skipping logs the slot's preselected alternative,
      // or for a Song slot "Song playing": the slot was skipped, not the song it had queued.
      const ex = completed ? picked : slot.song ? SKIPPED_SONG : preselected(slot)
      const bpm = ex.bpm === null ? null : completed && isValidBpm(typedBpm) ? typedBpm : ex.bpm
      const playedSeconds = Math.round(elapsedMs / 1000)
      const timeUp = picked.allocatedSeconds !== null && elapsedMs >= picked.allocatedSeconds * 1000
      const isLast = index + 1 >= r.day.slots.length
      const logId = await window.api.sessions.log({
        sessionId: r.sessionId,
        exerciseId: ex.id,
        exerciseName: ex.name,
        // A song is logged on the instrument picked for it; a skipped one on none.
        instrumentId: completed ? instrumentFor(index, slot) : ex.instrumentId,
        status,
        bpm,
        // Songs have no set time: credit what was actually played, if any.
        secondsAllocated:
          ex.allocatedSeconds ?? (completed && playedSeconds > 0 ? playedSeconds : null),
        finishesSession: isLast
      })
      if (completed) playFinishChime()
      if (isLast) await days.reloadDone().catch(() => {}) // "done" offers what's still suggested

      const nextResults = { ...results, [index]: { status, exerciseId: ex.id } }
      update({
        ...queuedAt(isLast ? index : index + 1),
        ...(isLast && {
          phase: 'done',
          askRecord: mostlyUndone(nextResults, r.day.slots.length)
        }),
        results: nextResults,
        lastLog: {
          logId,
          status,
          name: ex.name,
          index,
          pickedId: picked.id,
          bpmText: state.bpmText,
          elapsedMs,
          resume: phase === 'running' && !timeUp
        },
        error: null
      })
      if (isLast) onChanged()
    } catch (err) {
      // Pausing stops the clock from retrying the save every tick once time is up.
      // Resume (or Finish/Skip) tries again.
      update({ paused: true, error: `Couldn't save this exercise: ${errorText(err)}` })
    } finally {
      busy.current = false
    }
  }

  async function undo(): Promise<void> {
    const last = state.lastLog
    if (!last || !run || busy.current) return
    busy.current = true
    try {
      await window.api.sessions.undoLog(last.logId)
      const nextResults = { ...results }
      delete nextResults[last.index]
      update({
        ...queuedAt(last.index),
        pickedId: last.pickedId,
        bpmText: last.bpmText,
        // Mid-exercise: back where it was, paused (Space resumes). Otherwise queued again.
        ...(last.resume && {
          phase: 'running',
          clockStart: { ms: last.elapsedMs },
          paused: true,
          metronomeOn: true
        }),
        results: nextResults,
        lastLog: null,
        error: null
      })
      if (phase === 'done') {
        days.reloadDone()
        onChanged()
      }
    } catch (err) {
      update({ error: `Couldn't undo: ${errorText(err)}` })
    } finally {
      busy.current = false
    }
  }

  async function end(next?: number | null, discard = false): Promise<void> {
    try {
      if (run && discard) await window.api.sessions.discard(run.sessionId)
      else if (run && phase !== 'done') await window.api.sessions.finish(run.sessionId)
    } catch (err) {
      update({ error: `Couldn't end the session: ${errorText(err)}` })
      return
    }
    setState(NOT_STARTED)
    days.choose(next)
    await days.reloadDone()
    onChanged()
  }

  function chooseDay(id: number | null): void {
    if (run) return void end(id)
    days.choose(id)
    update({ swaps: {}, pickedId: null, bpmText: null })
  }

  function applyExerciseEdit(updated: Exercise): void {
    const { description, bpm } = updated
    const patch = (s: Slot): Slot => ({
      ...s,
      exercises: s.exercises.map((e) => (e.id === updated.id ? { ...e, description, bpm } : e))
    })
    setState((s) => ({
      ...s,
      run: s.run && { ...s.run, day: { ...s.run.day, slots: s.run.day.slots.map(patch) } },
      swaps: Object.fromEntries(
        Object.entries(s.swaps).map(([i, swap]) => [i, { ...swap, slot: patch(swap.slot) }])
      )
    }))
    onChanged() // the library, and the day once this session is over
  }

  const canSaveStartBpm =
    !!picked && picked.bpm !== null && isValidBpm(typedBpm) && typedBpm !== picked.bpm
  async function saveStartBpm(): Promise<void> {
    if (!picked) return
    try {
      applyExerciseEdit(await window.api.exercises.patch(picked.id, { bpm: typedBpm }))
    } catch (err) {
      update({ error: `Couldn't save the starting BPM: ${errorText(err)}` })
    }
  }

  // Main asks before the window closes while a session is active.
  const live = run !== null && phase !== 'done'
  const activeId = live ? run.sessionId : null
  const undone = mostlyUndone(results, day?.slots.length ?? 0)
  useEffect(() => {
    window.api.sessions.setActive(activeId, undone)
  }, [activeId, undone])

  return {
    ...state,
    live,
    day,
    slot,
    picked,
    bpmValue,
    completed: countOf(results, 'completed'),
    skipped: countOf(results, 'skipped'),
    mostlyUndone: undone,
    choiceFor,
    instrumentFor,
    swappedFrom: (i) => (swaps[i] && preset?.slots[i]) ?? null,
    play,
    togglePause: () => setState((s) => ({ ...s, paused: !s.paused })),
    toggleMetronome: () => setState((s) => ({ ...s, metronomeOn: !s.metronomeOn })),
    pick: (exerciseId) => update({ pickedId: exerciseId, bpmText: null }),
    setBpmText: (bpmText) => update({ bpmText }),
    setSongInstrument,
    swap,
    log,
    undo,
    end,
    chooseDay,
    keepRecorded: () => update({ askRecord: false }),
    applyExerciseEdit,
    saveStartBpm: canSaveStartBpm ? saveStartBpm : undefined
  }
}

/** What skipping a Song slot logs: nothing was played, on anything. */
const SKIPPED_SONG = {
  id: SONG_PLAYING_ID,
  instrumentId: null,
  name: SONG_PLAYING_NAME,
  bpm: null,
  allocatedSeconds: null
}

/** Changes when the day or what's in its slots does, but not when an exercise is edited. */
const structureOf = (day: Day): string =>
  `${day.id}:${day.slots.map((s) => (s.song ? 'song' : s.exercises.map((e) => e.id).join('/')))}`
