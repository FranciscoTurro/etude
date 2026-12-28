import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'

interface Props {
  open: boolean
  /** The day was completed (mostly by skipping), so it's already recorded and can't go on */
  ended: boolean
  /** Little of it was done: offers not to record it */
  askToRecord: boolean
  completed: number
  total: number
  nothingLogged: boolean
  /** An exercise is halfway */
  inProgress: boolean
  /** Closed without ending: keep going, or keep it recorded if it had ended */
  onClose: () => void
  onEnd: (record: boolean) => void
}

/** Confirms ending a session, and asks whether to record it if little of it was done. */
export function EndSessionDialog({
  open,
  ended,
  askToRecord,
  completed,
  total,
  nothingLogged,
  inProgress,
  onClose,
  onEnd
}: Props): React.JSX.Element {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {askToRecord ? 'Record this session?' : 'End this session?'}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {askToRecord
              ? `You completed ${completed} of ${total} exercises. Not recording it deletes the session for good.`
              : nothingLogged
                ? "Nothing's done yet, so it won't be recorded."
                : `Exercises already done stay logged.${inProgress ? " The one in progress won't be." : ''}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {!ended && <AlertDialogCancel>Keep going</AlertDialogCancel>}
          {askToRecord && (
            <AlertDialogAction variant="destructive" onClick={() => onEnd(false)}>
              Don&apos;t record
            </AlertDialogAction>
          )}
          <AlertDialogAction
            variant={askToRecord ? 'default' : 'destructive'}
            onClick={() => (ended ? onClose() : onEnd(true))}
          >
            {askToRecord ? 'Record' : 'End session'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
