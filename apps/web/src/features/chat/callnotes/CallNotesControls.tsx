import type { CallNotesController } from './useCallNotes'

type NotesProps = { notes: CallNotesController; userId: string; peerName: string }

export function CallNotesButton({
  notes,
  subtitlesOn,
}: {
  notes: CallNotesController
  subtitlesOn: boolean
}) {
  const on = notes.status === 'on'
  // Notes are written from subtitle lines, which both people already agreed to.
  const needsSubtitles = !on && !subtitlesOn
  return (
    <button
      type="button"
      onClick={on ? notes.stop : notes.start}
      disabled={notes.pending || needsSubtitles}
      aria-pressed={on}
      title={
        needsSubtitles
          ? 'Turn on subtitles first. Notes are written from the subtitles.'
          : undefined
      }
    >
      {on ? 'Stop notes' : 'Take notes'}
    </button>
  )
}

export function CallNotesStatus({ notes, userId, peerName }: NotesProps) {
  const message = notesMessage(notes, userId, peerName)
  if (!message && !notes.error) return null
  return (
    <div className={`call-notes-status ${notes.status === 'on' ? 'on' : ''}`}>
      {message && <p role="status">{message}</p>}
      {notes.error && (
        <p className="call-subtitle-error" role="alert">
          {notes.error}
        </p>
      )}
    </div>
  )
}

function notesMessage(notes: CallNotesController, userId: string, peerName: string) {
  const who = notes.changedBy === userId ? 'You' : peerName
  if (notes.status === 'on')
    return `${who} turned on call notes. What you both say is saved, and notes are posted in this chat after the call.`
  switch (notes.reason) {
    case 'stopped':
      return `${who} turned call notes off. Notes will be written from what was saved so far.`
    case 'subtitles-off':
      return 'Call notes paused because subtitles turned off.'
    case 'limit':
      return 'Call notes stopped because this call reached the notes limit.'
    case 'error':
      return 'Call notes could not start. Try again in a moment.'
    default:
      return null
  }
}
