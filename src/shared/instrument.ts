/** Guitar and Bass to start with (migration 005); the list is managed in Settings. */
export interface Instrument {
  id: number
  name: string
}

/** The instrument's name, or a fallback for an unknown/missing id. */
export const instrumentName = (instruments: Instrument[], id: number | null): string =>
  (id !== null && instruments.find((i) => i.id === id)?.name) || 'Any instrument'

/** `id` is the instrument being renamed, null for a new one. */
export function validateInstrumentName(
  name: string,
  instruments: Instrument[],
  id: number | null
): string | null {
  const clean = name.trim().toLowerCase()
  if (!clean) return 'Name is required'
  if (instruments.some((i) => i.id !== id && i.name.toLowerCase() === clean)) {
    return 'There is already an instrument with that name'
  }
  return null
}
