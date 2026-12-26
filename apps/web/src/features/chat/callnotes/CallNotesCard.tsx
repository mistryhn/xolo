import type { CallNotes } from '@xolo/protocol'

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

// Shown in the chat in place of a normal bubble for "call_notes" messages.
export function CallNotesCard({
  notes,
  author,
  own,
}: {
  notes: CallNotes
  author: string
  own: boolean
}) {
  const minutes = Math.max(
    1,
    Math.round((Date.parse(notes.endedAt) - Date.parse(notes.startedAt)) / 60_000),
  )
  return (
    <section className="call-notes-card" aria-label="Call notes">
      <header className="call-notes-header">
        <span className="call-notes-kicker">Call notes</span>
        <time dateTime={notes.startedAt}>
          {formatTime(notes.startedAt)} – {formatTime(notes.endedAt)} · {minutes} min
        </time>
      </header>
      <p className="call-notes-summary">{notes.summary}</p>
      {notes.decisions.length > 0 && (
        <div className="call-notes-section">
          <h4>Decisions</h4>
          <ul>
            {notes.decisions.map((decision, index) => (
              <li key={`${index}-${decision}`}>{decision}</li>
            ))}
          </ul>
        </div>
      )}
      {notes.actionItems.length > 0 && (
        <div className="call-notes-section">
          <h4>Action items</h4>
          <ul className="call-notes-tasks">
            {notes.actionItems.map((item, index) => {
              const details = [item.assignee, item.dueDate && `due ${item.dueDate}`]
                .filter(Boolean)
                .join(' · ')
              return (
                <li key={`${index}-${item.text}`}>
                  <span>{item.text}</span>
                  {details && <small>{details}</small>}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <footer className="call-notes-footer">
        Notes turned on by {own ? 'you' : author}
        {notes.source === 'fallback' && ' · AI notes unavailable'}
      </footer>
    </section>
  )
}
