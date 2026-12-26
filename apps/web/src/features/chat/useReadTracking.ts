import { useEffect, useRef } from 'react'
import { socket } from '../../lib/socket'
import { useChatStore } from '../../store/chatStore'

// Tells the server the newest message the user has actually seen in the open chat.
// Nothing is reported while the tab is hidden, so messages that arrive then stay unread.
export function useReadTracking() {
  const activeChatId = useChatStore((state) => state.activeChatId)
  const lastMessageId = useChatStore((state) => state.messages[state.messages.length - 1]?.id)
  const reported = useRef<string | null>(null)

  useEffect(() => {
    if (!activeChatId || !lastMessageId) return
    const report = () => {
      if (document.visibilityState !== 'visible' || !socket.connected) return
      const key = `${activeChatId}:${lastMessageId}`
      if (reported.current === key) return
      reported.current = key
      socket.emit('chat:read', { chatId: activeChatId, messageId: lastMessageId }, (result) => {
        // Allow a retry on the next visibility change or reconnect.
        if ('error' in result && reported.current === key) reported.current = null
      })
    }
    report()
    document.addEventListener('visibilitychange', report)
    socket.on('connect', report)
    return () => {
      document.removeEventListener('visibilitychange', report)
      socket.off('connect', report)
    }
  }, [activeChatId, lastMessageId])
}
