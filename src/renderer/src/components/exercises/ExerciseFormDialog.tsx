import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { errorText } from '@/lib/errors'
import { Segmented } from '@/components/common/Segmented'
import type { Instrument } from '../../../../shared/instrument'
import {
  MAX_BPM,
  validateExerciseInput,
  type Exercise,
  type ExerciseInput,
  type ExerciseInputErrors,
  type ExerciseKind
} from '../../../../shared/exercise'

interface Props {
  open: boolean
  /** What a new one will be (an existing one keeps its own) */
  kind: ExerciseKind
  instruments: Instrument[]
  /** Instrument a new one starts on */
  defaultInstrumentId: number
  /** null = create a new exercise */
  exercise: Exercise | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}

export function ExerciseFormDialog({
  open,
  kind,
  instruments,
  defaultInstrumentId,
  exercise,
  onOpenChange,
  onSaved
}: Props): React.JSX.Element {
  const noun = (exercise?.kind ?? kind) === 'song' ? 'song' : 'exercise'
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {exercise ? 'Edit' : 'New'} {noun}
          </DialogTitle>
        </DialogHeader>
        {/* keyed so the fields reset every time the dialog opens for a different exercise */}
        {open && (
          <ExerciseForm
            key={exercise?.id ?? 'new'}
            kind={exercise?.kind ?? kind}
            instruments={instruments}
            defaultInstrumentId={defaultInstrumentId}
            exercise={exercise}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ExerciseForm({
  kind,
  instruments,
  defaultInstrumentId,
  exercise,
  onSaved
}: {
  kind: ExerciseKind
  instruments: Instrument[]
  defaultInstrumentId: number
  exercise: Exercise | null
  onSaved: () => void
}): React.JSX.Element {
  const [instrumentId, setInstrumentId] = useState<number>(
    exercise?.instrumentId ?? defaultInstrumentId
  )
  const [name, setName] = useState(exercise?.name ?? '')
  const [description, setDescription] = useState(exercise?.description ?? '')
  const [bpm, setBpm] = useState(exercise?.bpm?.toString() ?? '')
  const song = kind === 'song'
  const allocated = exercise?.allocatedSeconds ?? 300
  const [minutes, setMinutes] = useState(String(Math.floor(allocated / 60)))
  const [seconds, setSeconds] = useState(String(allocated % 60))
  const [errors, setErrors] = useState<ExerciseInputErrors>({})
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    const input: ExerciseInput = {
      kind,
      instrumentId: song ? null : instrumentId,
      name,
      description,
      bpm: bpm.trim() === '' ? null : Number(bpm),
      allocatedSeconds: song ? null : (Number(minutes) || 0) * 60 + (Number(seconds) || 0)
    }
    const found = validateExerciseInput(input)
    setErrors(found)
    if (Object.keys(found).length) return

    setSaving(true)
    setSaveError(null)
    try {
      if (exercise) await window.api.exercises.update(exercise.id, input)
      else await window.api.exercises.create(input)
      onSaved()
    } catch (err) {
      setSaveError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="ex-name">Name</Label>
        <Input
          id="ex-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={!!errors.name}
          autoFocus
        />
        <FieldError message={errors.name} />
      </div>

      {/* Songs go with any instrument: it's picked when the song comes up in practice. */}
      <div className={song ? 'hidden' : 'grid gap-1.5'}>
        <Label>Instrument</Label>
        <Segmented
          kind="toggle"
          size="sm"
          label="Instrument"
          className="w-fit"
          options={instruments.map((i) => ({ value: String(i.id), label: i.name }))}
          value={String(instrumentId)}
          onChange={(v) => setInstrumentId(Number(v))}
        />
        <FieldError message={errors.instrumentId} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="ex-description">Observations</Label>
        <Textarea
          id="ex-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
        />
      </div>

      <div className={song ? 'grid gap-4' : 'grid grid-cols-2 items-start gap-4'}>
        <div className="grid gap-1.5">
          <Label htmlFor="ex-bpm">BPM</Label>
          <Input
            id="ex-bpm"
            type="number"
            min={1}
            max={MAX_BPM}
            placeholder="None"
            value={bpm}
            onChange={(e) => setBpm(e.target.value)}
            aria-invalid={!!errors.bpm}
          />
          <FieldError message={errors.bpm} />
        </div>

        {!song && (
          <div className="grid gap-1.5">
            <Label htmlFor="ex-minutes">Time (min : sec)</Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="ex-minutes"
                type="number"
                min={0}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                aria-invalid={!!errors.allocatedSeconds}
                aria-label="Minutes"
              />
              <span className="text-muted-foreground">:</span>
              <Input
                type="number"
                min={0}
                max={59}
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
                aria-invalid={!!errors.allocatedSeconds}
                aria-label="Seconds"
              />
            </div>
            <FieldError message={errors.allocatedSeconds} />
          </div>
        )}
      </div>

      <FieldError message={saveError ?? undefined} />

      <DialogFooter>
        <Button type="submit" disabled={saving}>
          {exercise ? 'Save changes' : song ? 'Create song' : 'Create exercise'}
        </Button>
      </DialogFooter>
    </form>
  )
}

function FieldError({ message }: { message?: string }): React.JSX.Element | null {
  return message ? <p className="text-xs text-destructive">{message}</p> : null
}
