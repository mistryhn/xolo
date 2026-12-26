import type { Digest } from '@xolo/protocol'
import { formatMessageDay } from '../../lib/dates'

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function formatSince(value: string) {
  const date = new Date(value)
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const day = formatMessageDay(date)
  return day === 'Today' ? time : `${day} ${time}`
}

export function DigestPanel({
  digest,
  onOpenChat,
  onDismiss,
}: {
  digest: Digest
  onOpenChat: (chatId: string, messageIds: string[]) => void
  onDismiss: () => void
}) {
  const moreChats = digest.chatCount - digest.items.length
  return (
    <section className="digest-panel" aria-label="While you were away">
      <header className="digest-header">
        <div className="digest-title">
          <span className="digest-kicker">While you were away</span>
          <strong>{digest.headline}</strong>
        </div>
        <button
          className="digest-dismiss"
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss digest"
          title="Dismiss"
        >
          ×
        </button>
      </header>
      <p className="digest-meta">
        {plural(digest.messageCount, 'new message')} in {plural(digest.chatCount, 'chat')} · since{' '}
        {formatSince(digest.periodStart)}
      </p>
      <ul className="digest-items">
        {digest.items.map((item) => (
          <li key={item.chatId} className={`digest-item ${item.priority === 'high' ? 'high' : ''}`}>
            <div className="digest-item-title">
              <strong>{item.chatName}</strong>
              {item.priority === 'high' && <span className="digest-priority">Needs you</span>}
              <small>{item.messageCount} new</small>
            </div>
            <p>{item.summary}</p>
            <button
              className="digest-open"
              type="button"
              onClick={() => onOpenChat(item.chatId, item.messageIds)}
            >
              Open chat
            </button>
          </li>
        ))}
      </ul>
      {moreChats > 0 && (
        <p className="digest-note">And {plural(moreChats, 'more chat')} with new messages.</p>
      )}
      {digest.source === 'fallback' && (
        <p className="digest-note">AI summary unavailable, so this shows the latest messages.</p>
      )}
    </section>
  )
}
