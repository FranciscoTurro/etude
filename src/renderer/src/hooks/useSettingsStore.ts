import { useRef, useState } from 'react'
import type { Settings } from '../../../shared/settings'

export interface SettingsStore {
  /** undefined = never set (or not loaded yet) */
  text: (key: string) => string | undefined
  /** undefined = never set, or not a number */
  number: (key: string) => number | undefined
  /** On/off settings are on until turned off. */
  flag: (key: string) => boolean
  /** Applies at once. `saveDelayMs` waits before saving, for sliders and typing. */
  set: (key: string, value: string | number | boolean, saveDelayMs?: number) => void
}

/** Reads and changes the saved settings, which are stored as strings. */
export function useSettingsStore(saved: Settings | null): SettingsStore {
  // Changes made here win over `saved`, which is only as fresh as the last reload.
  const [changed, setChanged] = useState<Settings>({})
  // One timer per setting, so changing one doesn't cancel another's pending save.
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const text = (key: string): string | undefined => changed[key] ?? saved?.[key]

  function number(key: string): number | undefined {
    const value = text(key)
    return value && Number.isFinite(Number(value)) ? Number(value) : undefined
  }

  function set(key: string, value: string | number | boolean, saveDelayMs = 0): void {
    const stored = typeof value === 'boolean' ? (value ? '1' : '0') : String(value)
    setChanged((prev) => ({ ...prev, [key]: stored }))
    clearTimeout(timers.current[key])
    // A failed save isn't caught here: App shows it.
    const save = (): void => void window.api.settings.set(key, stored)
    if (saveDelayMs > 0) timers.current[key] = setTimeout(save, saveDelayMs)
    else save()
  }

  return { text, number, flag: (key) => text(key) !== '0', set }
}
