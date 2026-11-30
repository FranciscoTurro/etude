import { useEffect, useState } from 'react'
import { CheckIcon, CopyIcon, DownloadIcon } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { errorText } from '@/lib/errors'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** The practice summary as Markdown, ready to copy into an AI chat or save as a .md. */
export function SummaryDialog({ open, onOpenChange }: Props): React.JSX.Element {
  const [text, setText] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  // Rebuilt on every open, so it always reflects the latest practice.
  useEffect(() => {
    if (!open) return
    setText(null)
    setCopied(false)
    setStatus(null)
    window.api.data
      .summary()
      .then(setText)
      .catch((err) => setStatus({ ok: false, text: errorText(err) }))
  }, [open])

  async function copy(): Promise<void> {
    if (text === null) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      setStatus({ ok: false, text: errorText(err) })
    }
  }

  async function save(): Promise<void> {
    setStatus(null)
    try {
      const path = await window.api.data.saveSummary()
      if (path) setStatus({ ok: true, text: `Saved to ${path}` })
    } catch (err) {
      setStatus({ ok: false, text: errorText(err) })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Practice summary</DialogTitle>
          <DialogDescription>
            Paste it into an AI chat, then ask something like &ldquo;This is my practice right now.
            Any suggestions?&rdquo;
          </DialogDescription>
        </DialogHeader>
        <textarea
          readOnly
          value={text ?? 'Building summary…'}
          aria-label="Practice summary"
          className="min-h-80 w-full flex-1 resize-none rounded-lg border border-input bg-transparent px-3 py-2 font-mono text-xs leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        />
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={copy} disabled={text === null}>
            {copied ? <CheckIcon /> : <CopyIcon />} {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button variant="outline" size="sm" onClick={save} disabled={text === null}>
            <DownloadIcon /> Download .md
          </Button>
          {status && (
            <p
              className={
                status.ok
                  ? 'min-w-0 truncate text-xs text-muted-foreground'
                  : 'text-xs text-destructive'
              }
              title={status.text}
            >
              {status.text}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
