import { useState } from 'react'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { errorText } from '@/lib/errors'
import type { Instrument } from '../../../../shared/instrument'

interface Props {
  instruments: Instrument[]
  onChanged: () => void
}

/** The instruments you play: add, rename in place, delete the unused ones. */
export function InstrumentsSection({ instruments, onChanged }: Props): React.JSX.Element {
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>): Promise<boolean> {
    setError(null)
    try {
      await action()
      onChanged()
      return true
    } catch (err) {
      setError(errorText(err))
      return false
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <div className="flex flex-col">
        <span className="text-sm font-medium">Instruments</span>
        <span className="text-xs text-muted-foreground">
          Every exercise belongs to one. Click a name to change it.
        </span>
      </div>
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto p-1">
        {instruments.map((i) => (
          <li key={i.id} className="flex items-center gap-2">
            <NameInput
              name={i.name}
              onRename={(name) => run(() => window.api.instruments.rename(i.id, name))}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={instruments.length <= 1}
              onClick={() => run(() => window.api.instruments.delete(i.id))}
              title={`Delete ${i.name}`}
              aria-label={`Delete ${i.name}`}
            >
              <Trash2Icon />
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex items-center gap-2 px-1"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await run(() => window.api.instruments.create(newName))) setNewName('')
        }}
      >
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New instrument"
          aria-label="New instrument"
        />
        <Button type="submit" variant="outline" size="sm" disabled={!newName.trim()}>
          <PlusIcon /> Add
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function NameInput({
  name,
  onRename
}: {
  name: string
  onRename: (name: string) => Promise<boolean>
}): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null) // null = not editing
  async function commit(): Promise<void> {
    // A rejected name goes back to the saved one; the error says why.
    if (draft !== null && draft.trim() !== name) await onRename(draft)
    setDraft(null)
  }
  return (
    <Input
      value={draft ?? name}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape' && draft !== null) {
          e.stopPropagation() // cancel the edit, don't close the dialog
          setDraft(null)
        }
      }}
      aria-label={`Name of ${name}`}
    />
  )
}
