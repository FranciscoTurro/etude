import { useEffect, useRef, useState } from 'react'
import { SILENCE_HOLD_MS } from '../../../shared/settings'

/** Sound this recent counts as still playing, rather than as a pause that's being held. */
const PLAYING_MS = 150

/** Where the clock counts from. Each new object restarts it, even from the same time. */
export interface ClockStart {
  ms: number
}

interface Reading {
  start: ClockStart
  elapsedMs: number
  sound: 'playing' | 'holding' | 'waiting'
  /** While holding: seconds of silence left before the clock stops */
  holdSeconds: number
}

const readingAt = (start: ClockStart): Reading => ({
  start,
  elapsedMs: start.ms,
  sound: 'waiting',
  holdSeconds: 0
})

interface PracticeClock extends Reading {
  /** The exact time right now, for handlers (elapsedMs is as of the last render) */
  now: () => number
}

/** Times the current exercise. It only advances while there's sound, or within the hold after it. */
export function usePracticeClock(opts: {
  start: ClockStart
  running: boolean
  paused: boolean
  /** Advance whatever the mic hears */
  free: boolean
  lastAboveRef: React.RefObject<number>
  /** null = no set time: counts up until stopped */
  limitMs: number | null
  /** Called on every tick past the limit, until the clock is restarted, paused or stopped */
  onTimeUp: () => void
}): PracticeClock {
  const { start, running, lastAboveRef } = opts
  const latest = useRef(opts)
  latest.current = opts

  const [shown, setShown] = useState(() => readingAt(start))
  const exact = useRef(shown)
  // A reading from before the last restart doesn't count.
  const reading = shown.start === start ? shown : readingAt(start)

  useEffect(() => {
    if (!running) return
    let last = performance.now()
    const timer = setInterval(() => {
      const { paused, free, limitMs, onTimeUp } = latest.current
      const now = performance.now()
      const dt = now - last
      last = now
      if (paused) return
      const silence = now - lastAboveRef.current
      const counting = free || silence < SILENCE_HOLD_MS
      const before = exact.current.start === start ? exact.current.elapsedMs : start.ms
      exact.current = {
        start,
        elapsedMs: counting ? before + dt : before,
        sound: free || silence < PLAYING_MS ? 'playing' : counting ? 'holding' : 'waiting',
        holdSeconds: Math.ceil((SILENCE_HOLD_MS - silence) / 1000)
      }
      setShown(exact.current)
      if (counting && limitMs !== null && exact.current.elapsedMs >= limitMs) onTimeUp()
    }, 100)
    return () => clearInterval(timer)
  }, [running, start, lastAboveRef])

  return {
    ...reading,
    now: () => (exact.current.start === start ? exact.current.elapsedMs : start.ms)
  }
}

/** Whole seconds since `startedAt` (performance.now()), silence and pauses included. Freezes when not live. */
export function useSessionSeconds(startedAt: number | null, live: boolean): number {
  const [ms, setMs] = useState(0)
  useEffect(() => {
    if (startedAt === null) return setMs(0)
    if (!live) return
    const tick = (): void => setMs(performance.now() - startedAt)
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [startedAt, live])
  return Math.floor(ms / 1000)
}
