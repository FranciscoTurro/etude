import { useEffect, useRef, useState } from 'react'
import { cn } from 'cn'
import { errorText } from '@/lib/errors'
import type { Exercise, ExercisePatch } from '../../../../shared/exercise'
import type { SlotExercise } from '../../../../shared/day'

interface Props {
  /** The exercise on screen; null shows `emptyText`. */
  exercise: SlotExercise | null
  emptyText: string
  /** After a save, so the practice screen (and the library) pick up the change. */
  onSaved: (updated: Exercise) => void
}

/**
 * The current exercise's observations and starting BPM, editable in place.
 * Typing saves on its own (shortly after you stop, and when you leave the field).
 */
export function ExerciseNotes({ exercise, emptyText, onSaved }: Props): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2 rounded-[calc(var(--radius)*2)] bg-primary p-6 text-primary-foreground md:min-h-0 md:shrink-0 md:basis-[30%] dark:bg-card dark:text-card-foreground dark:shadow-paper">
      {exercise ? (
        // Keyed so switching exercises starts from that one's saved text.
        <Editor key={exercise.id} exercise={exercise} onSaved={onSaved} />
      ) : (
        <>
          <h2 className="text-sm font-medium opacity-70">Observations</h2>
          <p className="text-lg opacity-70 xl:text-xl">{emptyText}</p>
        </>
      )}
    </section>
  )
}

type SaveState =
  { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; text: string }

const SAVE_DELAY_MS = 600

function Editor({
  exercise,
  onSaved
}: {
  exercise: SlotExercise
  onSaved: (updated: Exercise) => void
}): React.JSX.Element {
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved

  async function send(patch: ExercisePatch): Promise<boolean> {
    setSave({ kind: 'saving' })
    try {
      onSavedRef.current(await window.api.exercises.patch(exercise.id, patch))
      setSave({ kind: 'saved' })
      return true
    } catch (err) {
      setSave({ kind: 'error', text: errorText(err) })
      return false
    }
  }

  // ---- observations ----
  const [text, setText] = useState(exercise.description)
  const savedText = useRef(exercise.description)
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined)
  const textRef = useRef(text)
  textRef.current = text

  function flushText(): void {
    clearTimeout(pending.current)
    const t = textRef.current
    if (t.trim() === savedText.current.trim()) return
    savedText.current = t
    void send({ description: t })
  }
  function changeText(t: string): void {
    setText(t)
    clearTimeout(pending.current)
    pending.current = setTimeout(flushText, SAVE_DELAY_MS)
  }
  // Moving on to the next exercise mid-typing still saves what was typed.
  const flushRef = useRef(flushText)
  flushRef.current = flushText
  useEffect(() => () => flushRef.current(), [])

  // ---- starting BPM ----
  const shownBpm = exercise.bpm === null ? '' : String(exercise.bpm)
  const [bpmDraft, setBpmDraft] = useState<string | null>(null) // null = not editing
  async function commitBpm(): Promise<void> {
    if (bpmDraft === null) return
    const t = bpmDraft.trim()
    if (t === shownBpm) return setBpmDraft(null)
    const n = Number(t)
    if (t !== '' && (!Number.isInteger(n) || n <= 0 || n > 400)) {
      setSave({ kind: 'error', text: 'BPM must be a whole number between 1 and 400' })
      return
    }
    if (await send({ bpm: t === '' ? null : n })) setBpmDraft(null)
  }

  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium opacity-70">Observations</h2>
        <span className="min-w-0 truncate text-sm opacity-70" title={exercise.name}>
          {exercise.name}
        </span>
      </div>
      <textarea
        value={text}
        onChange={(e) => changeText(e.target.value)}
        onBlur={flushText}
        placeholder="No observations yet. Type to add some."
        aria-label={`Observations for ${exercise.name}`}
        className="min-h-0 w-full flex-1 resize-none rounded-lg bg-transparent text-lg leading-relaxed outline-none placeholder:text-current placeholder:opacity-50 focus-visible:ring-2 focus-visible:ring-current/30 xl:text-xl"
      />
      <div className="flex items-center justify-between gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="opacity-70">Starting BPM</span>
          <input
            type="number"
            min={1}
            max={400}
            placeholder="None"
            value={bpmDraft ?? shownBpm}
            onChange={(e) => setBpmDraft(e.target.value)}
            onBlur={commitBpm}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setBpmDraft(null)
                setSave({ kind: 'idle' })
              }
            }}
            className="h-7 w-16 rounded-md bg-current/10 px-2 text-center font-mono outline-none [appearance:textfield] placeholder:text-current placeholder:opacity-50 focus-visible:ring-2 focus-visible:ring-current/30 [&::-webkit-inner-spin-button]:appearance-none"
            aria-label={`Starting BPM for ${exercise.name}`}
          />
        </label>
        <span
          className={cn('truncate', save.kind === 'error' ? 'text-destructive' : 'opacity-60')}
          role={save.kind === 'error' ? 'alert' : undefined}
          aria-live="polite"
        >
          {save.kind === 'saving'
            ? 'Saving…'
            : save.kind === 'saved'
              ? 'Saved'
              : save.kind === 'error'
                ? `Not saved: ${save.text}`
                : ''}
        </span>
      </div>
    </>
  )
}
