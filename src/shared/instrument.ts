/** Instruments are fixed (seeded by migration 005): Guitar and Bass. */
export interface Instrument {
  id: number
  name: string
}

/** The instrument's name, or a fallback for an unknown/missing id. */
export const instrumentName = (instruments: Instrument[], id: number | null): string =>
  (id !== null && instruments.find((i) => i.id === id)?.name) || 'Any instrument'
