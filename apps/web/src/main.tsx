import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChatWindow } from './features/chat/ChatWindow'
import { socket, connectSocket } from './lib/socket'
import { fetchWithRetry } from './lib/fetchWithRetry'
import { getQueue, removeFromQueue } from './lib/messageQueue'
import { useChatStore, type Message } from './store/chatStore'
import { usePresenceStore } from './store/presenceStore'
import type { AttachmentStatusUpdate, PresenceState } from '@xolo/protocol'
import { ThemeProvider } from './theme/ThemeProvider'
import { ThemeToggle } from './theme/ThemeToggle'
import { VideoCallOverlay, VideoCallProvider } from './features/chat/useVideoCall'
import { useReadTracking } from './features/chat/useReadTracking'
import { DigestPanel } from './features/digest/DigestPanel'
import { useDigest } from './features/digest/useDigest'
import './styles.css'

const api = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

type Session = { token: string; user: { id: string; name: string; email: string } }
type Person = { id: string; name: string; presence?: PresenceState }
type Conversation = {
  id: string
  createdAt: string
  otherUser: Person & { presence: PresenceState }
  lastMessage: { body: string; createdAt: string } | null
  unreadCount: number
}

function App() {
  const [session, setSession] = useState<Session | null>(() =>
    JSON.parse(localStorage.getItem('xolo-session') ?? 'null'),
  )
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [chats, setChats] = useState<Conversation[]>([])
  const [contacts, setContacts] = useState<Person[]>([])
  const [search, setSearch] = useState('')
  const [active, setActive] = useState<Conversation | null>(null)
  const [loadingChats, setLoadingChats] = useState(false)
  const [loadingChatId, setLoadingChatId] = useState<string | null>(null)
  const [connectionState, setConnectionState] = useState<'online' | 'connecting' | 'offline'>(
    'connecting',
  )
  const {
    activeChatId,
    setActive: setActiveChat,
    add,
    applyReaction,
    applyModeration,
    applyAttachmentStatus,
    setFocusMessages,
  } = useChatStore()
  const { setPresence, setTyping } = usePresenceStore()
  const flushingQueue = useRef(false)
  useReadTracking()
  const {
    digest,
    settings: digestSettings,
    dismiss: dismissDigest,
    setEnabled: setDigestEnabled,
  } = useDigest(session?.token ?? null)
  const totalUnread = chats.reduce((sum, chat) => sum + chat.unreadCount, 0)

  useEffect(() => {
    document.title = totalUnread ? `(${totalUnread > 99 ? '99+' : totalUnread}) Xolo` : 'Xolo'
  }, [totalUnread])

  const flushMessageQueue = useCallback(
    async (token: string) => {
      if (flushingQueue.current) return
      flushingQueue.current = true
      try {
        const queue = getQueue()
        if (!queue.length) return
        for (const item of queue) {
          try {
            const response = await fetchWithRetry(`${api}/api/chats/${item.chatId}/messages`, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ body: item.body, clientId: item.clientId }),
              timeout: 15000,
              retries: 1,
            })
            const json = await response.json()
            if (response.ok && json.data) {
              add({ ...json.data, createdAt: new Date(json.data.createdAt).toISOString() })
              removeFromQueue(item.id)
            } else if (!response.ok) {
              break
            }
          } catch {
            break
          }
        }
      } finally {
        flushingQueue.current = false
      }
    },
    [add],
  )

  const refreshChats = useCallback(
    async (token: string) => {
      setLoadingChats(true)
      try {
        const response = await fetchWithRetry(`${api}/api/chats`, {
          headers: { authorization: `Bearer ${token}` },
          timeout: 10000,
          retries: 1,
        })
        const json = await response.json()
        if (response.ok) {
          const conversations: Conversation[] = json.data ?? []
          setChats(conversations)
          conversations.forEach((chat) => {
            setPresence(chat.otherUser.id, chat.otherUser.presence)
            socket.emit('chat:join', { chatId: chat.id }, () => {})
          })
        }
      } catch {
        // keep existing chats on failure
      } finally {
        setLoadingChats(false)
      }
    },
    [setPresence],
  )

  useEffect(() => {
    if (!session) return
    connectSocket(session.token)
    const receiveMessage = (message: Message) => {
      add(message)
      // A message counts as unread unless its chat is open in a visible tab.
      const unseen =
        message.senderId !== session.user.id &&
        (message.chatId !== useChatStore.getState().activeChatId ||
          document.visibilityState !== 'visible')
      setChats((items) =>
        items
          .map((chat) =>
            chat.id === message.chatId
              ? {
                  ...chat,
                  lastMessage: { body: message.body, createdAt: message.createdAt },
                  unreadCount: unseen ? chat.unreadCount + 1 : chat.unreadCount,
                }
              : chat,
          )
          .sort((a, b) => {
            const aTime = a.lastMessage?.createdAt ?? a.createdAt
            const bTime = b.lastMessage?.createdAt ?? b.createdAt
            return new Date(bTime).getTime() - new Date(aTime).getTime()
          }),
      )
    }
    const onChatAvailable = () => void refreshChats(session.token)
    const receiveUnread = (data: { chatId: string; unreadCount: number }) =>
      setChats((items) =>
        items.map((chat) =>
          chat.id === data.chatId ? { ...chat, unreadCount: data.unreadCount } : chat,
        ),
      )
    const receiveReaction = (reaction: Parameters<typeof applyReaction>[0]) =>
      applyReaction(reaction, session.user.id)
    const receiveModeration = (data: { messageId: string; moderation: Message['moderation'] }) =>
      applyModeration(data.messageId, data.moderation ?? null)
    const receiveAttachmentStatus = (data: AttachmentStatusUpdate) => applyAttachmentStatus(data)
    const receivePresence = (data: { userId: string } & PresenceState) =>
      setPresence(data.userId, { online: data.online, lastSeenAt: data.lastSeenAt })
    const receiveTyping = (data: { chatId: string; userId: string; typing: boolean }) =>
      setTyping(data.chatId, data.userId, data.typing)
    const onConnect = () => {
      setConnectionState('online')
      void refreshChats(session.token)
      void flushMessageQueue(session.token)
      setChats((items) => {
        items.forEach((chat) => socket.emit('chat:join', { chatId: chat.id }, () => {}))
        return items
      })
    }
    const onDisconnect = () => setConnectionState('connecting')
    const onConnectError = () => setConnectionState('offline')
    const onReconnect = () => setConnectionState('online')
    const updateNetwork = () => setConnectionState(navigator.onLine ? 'online' : 'offline')
    socket.on('chat:message', receiveMessage)
    socket.on('chat:reaction', receiveReaction)
    socket.on('chat:moderation', receiveModeration)
    socket.on('attachment:status', receiveAttachmentStatus)
    socket.on('chat:available', onChatAvailable)
    socket.on('chat:unread', receiveUnread)
    socket.on('presence:update', receivePresence)
    socket.on('typing:update', receiveTyping)
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)
    socket.io.on('reconnect', onReconnect)
    window.addEventListener('online', updateNetwork)
    window.addEventListener('offline', updateNetwork)
    updateNetwork()
    const initialRefresh = window.setTimeout(() => void refreshChats(session.token), 0)
    void flushMessageQueue(session.token)
    return () => {
      window.clearTimeout(initialRefresh)
      socket.off('chat:message', receiveMessage)
      socket.off('chat:reaction', receiveReaction)
      socket.off('chat:moderation', receiveModeration)
      socket.off('attachment:status', receiveAttachmentStatus)
      socket.off('chat:available', onChatAvailable)
      socket.off('chat:unread', receiveUnread)
      socket.off('presence:update', receivePresence)
      socket.off('typing:update', receiveTyping)
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.io.off('reconnect', onReconnect)
      window.removeEventListener('online', updateNetwork)
      window.removeEventListener('offline', updateNetwork)
      socket.disconnect()
    }
  }, [
    session,
    add,
    applyReaction,
    applyModeration,
    applyAttachmentStatus,
    refreshChats,
    setPresence,
    setTyping,
    flushMessageQueue,
  ])

  useEffect(() => {
    const query = search.trim()
    if (!session || query.length < 2) return
    const timer = window.setTimeout(async () => {
      const response = await fetch(
        `${api}/api/chats/contacts?search=${encodeURIComponent(query)}`,
        { headers: { authorization: `Bearer ${session.token}` } },
      )
      const json = await response.json()
      if (response.ok) {
        const people: Person[] = json.data ?? []
        setContacts(people)
        people.forEach((person) => {
          if (person.presence) setPresence(person.id, person.presence)
        })
      }
    }, 200)
    return () => window.clearTimeout(timer)
  }, [search, session, setPresence])

  async function auth(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    try {
      const response = await fetch(`${api}/api/auth/${mode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          mode === 'login' ? { email: form.email, password: form.password } : form,
        ),
      })
      const json = await response.json()
      if (!response.ok) return setError(json.error?.message ?? 'Unable to continue')
      localStorage.setItem('xolo-session', JSON.stringify(json.data))
      setSession(json.data)
    } catch {
      setError('Could not connect to Xolo. Check that the server is running.')
    }
  }

  async function openChat(conversation: Conversation) {
    setError('')
    setActive(conversation)
    setActiveChat(conversation.id)
    // Clear the badge right away; the server confirms with chat:unread once history loads.
    setChats((items) =>
      items.map((chat) => (chat.id === conversation.id ? { ...chat, unreadCount: 0 } : chat)),
    )
    setPresence(conversation.otherUser.id, conversation.otherUser.presence)
    setLoadingChatId(conversation.id)
    void (async () => {
      try {
        const response = await fetch(`${api}/api/chats/${conversation.id}/messages`, {
          headers: { authorization: `Bearer ${session!.token}` },
        })
        const json = await response.json()
        if (!response.ok || json.error)
          throw new Error(json.error?.message ?? 'Could not load conversation')
        ;((json.data ?? []) as Message[]).forEach((message) =>
          add({ ...message, createdAt: new Date(message.createdAt).toISOString() }),
        )
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not load conversation')
      } finally {
        setLoadingChatId((current) => (current === conversation.id ? null : current))
      }
    })()
    socket.emit('chat:join', { chatId: conversation.id }, (result) => {
      if ('error' in result) setError(`Live updates unavailable: ${result.error}`)
    })
  }

  function openChatFromDigest(chatId: string, messageIds: string[]) {
    const conversation = chats.find((chat) => chat.id === chatId)
    if (!conversation) return setError('This chat is no longer available.')
    void openChat(conversation)
    // Set after openChat, because opening a chat clears any earlier focus.
    setFocusMessages(messageIds)
  }

  async function startChat(person: Person) {
    setError('')
    try {
      const response = await fetch(`${api}/api/chats`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${session!.token}`,
        },
        body: JSON.stringify({ recipientId: person.id }),
      })
      const json = await response.json()
      if (!response.ok) return setError(json.error?.message ?? 'Could not start chat')
      socket.emit('chat:created', { chatId: json.data.id }, () => {})
      const conversation: Conversation = {
        id: json.data.id,
        createdAt: json.data.createdAt,
        otherUser: {
          id: json.data.otherUser?.id ?? person.id,
          name: json.data.otherUser?.name ?? person.name,
          presence: json.data.otherUser?.presence ?? {
            online: false,
            lastSeenAt: null,
          },
        },
        lastMessage: null,
        unreadCount: 0,
      }
      setSearch('')
      setContacts([])
      const refreshed = await fetch(`${api}/api/chats`, {
        headers: { authorization: `Bearer ${session!.token}` },
      })
      const chatData = await refreshed.json()
      if (refreshed.ok) {
        const conversations: Conversation[] = chatData.data ?? []
        setChats(conversations)
        conversations.forEach((chat) => setPresence(chat.otherUser.id, chat.otherUser.presence))
        await openChat(conversations.find((chat) => chat.id === conversation.id) ?? conversation)
      } else {
        await openChat(conversation)
      }
    } catch {
      setError('Could not connect to Xolo. Check that the server is running.')
    }
  }

  if (!session)
    return (
      <main className="auth-page">
        <form className="auth-panel" onSubmit={auth}>
          <ThemeToggle />
          <div className="brand-mark">X</div>
          <h1>Xolo</h1>
          <p>Messages that bring people closer.</p>
          {mode === 'register' && (
            <input
              placeholder="Your name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          )}
          <input
            placeholder="Email address"
            type="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
          <input
            placeholder="Password"
            type="password"
            minLength={8}
            required
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          <button className="primary-button">
            {mode === 'login' ? 'Log in' : 'Create account'}
          </button>
          <button
            className="link"
            type="button"
            onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
          >
            {mode === 'login'
              ? 'New to Xolo? Create an account'
              : 'Already have an account? Log in'}
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      </main>
    )

  return (
    <VideoCallProvider userId={session.user.id}>
      <main className="app-shell">
        {(connectionState === 'connecting' || connectionState === 'offline') && (
          <div className="connection-banner" role="status">
            {connectionState === 'offline'
              ? 'Offline. Messages will be queued until reconnected.'
              : 'Reconnecting…'}
          </div>
        )}
        <section className="terminal-window">
          <header className="terminal-chrome">
            <div className="terminal-tabs">
              <div className="terminal-tab" aria-current="page">
                <span className="terminal-tab-icon" aria-hidden="true">
                  &gt;_
                </span>
                <span>Xolo Chat</span>
                <span className="terminal-tab-close" aria-hidden="true">
                  ×
                </span>
              </div>
              <span className="terminal-tab-add" aria-hidden="true">
                +
              </span>
            </div>
            <div className="window-controls" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </header>
          <section className="chat-layout">
            <aside className={`sidebar ${active ? 'sidebar-hidden-mobile' : ''}`}>
              <header className="sidebar-header">
                <div className="brand-lockup">
                  <span className="brand-mark small">X</span>
                  <strong>Xolo</strong>
                </div>
                <div className="account-tools">
                  <ThemeToggle />
                  {digestSettings?.available && (
                    <button
                      className="theme-toggle digest-toggle"
                      type="button"
                      aria-pressed={digestSettings.enabled}
                      aria-label={`Turn ${digestSettings.enabled ? 'off' : 'on'} the catch-up digest`}
                      title={
                        digestSettings.enabled
                          ? 'Catch-up digest is on: you get a summary when you come back'
                          : 'Catch-up digest is off'
                      }
                      onClick={() =>
                        void setDigestEnabled(!digestSettings.enabled).catch(() =>
                          setError('Could not update the digest setting'),
                        )
                      }
                    >
                      {digestSettings.enabled ? '🔔' : '🔕'}
                    </button>
                  )}
                  <span>{session.user.name}</span>
                  <button
                    className="text-button"
                    onClick={() => {
                      localStorage.removeItem('xolo-session')
                      socket.disconnect()
                      setSession(null)
                    }}
                  >
                    Log out
                  </button>
                </div>
              </header>
              <div className="search-wrap">
                <input
                  aria-label="Search people"
                  placeholder="Search people by name or email"
                  value={search}
                  onChange={(e) => {
                    const value = e.target.value
                    setSearch(value)
                    if (value.trim().length < 2) setContacts([])
                  }}
                />
              </div>
              {search.trim().length >= 2 ? (
                <div className="list-content">
                  <h2>People</h2>
                  {!contacts.length && <p className="empty-note">No people found.</p>}
                  {contacts.map((person) => (
                    <button
                      className="list-row"
                      key={person.id}
                      onClick={() => void startChat(person)}
                    >
                      <span className="avatar">{person.name.slice(0, 1).toUpperCase()}</span>
                      <span className="row-copy">
                        <strong>{person.name}</strong>
                        <small>Start a conversation</small>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="list-content">
                  {digest && (
                    <DigestPanel
                      digest={digest}
                      onOpenChat={openChatFromDigest}
                      onDismiss={() => void dismissDigest()}
                    />
                  )}
                  <h2>Chats</h2>
                  {loadingChats && <p className="empty-note">Loading chats...</p>}
                  {!loadingChats && chats.length === 0 && (
                    <p className="empty-note">
                      No conversations yet. Search for someone to message.
                    </p>
                  )}
                  {chats.map((chat) => (
                    <button
                      className={`list-row ${activeChatId === chat.id ? 'selected' : ''} ${
                        chat.unreadCount ? 'unread' : ''
                      }`}
                      key={chat.id}
                      onClick={() => void openChat(chat)}
                    >
                      <span className="avatar">
                        {chat.otherUser.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="row-copy">
                        <strong>{chat.otherUser.name}</strong>
                        <small>
                          {chat.lastMessage?.body ||
                            (chat.lastMessage ? 'Image' : 'Start a conversation')}
                        </small>
                      </span>
                      <span className="row-meta">
                        {chat.lastMessage && (
                          <time>
                            {new Date(chat.lastMessage.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </time>
                        )}
                        {chat.unreadCount > 0 && (
                          <span
                            className="unread-badge"
                            aria-label={`${chat.unreadCount} unread messages`}
                          >
                            {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </aside>
            <ChatWindow
              key={activeChatId ?? 'none'}
              title={active?.otherUser.name ?? ''}
              otherUserId={active?.otherUser.id ?? ''}
              currentUserId={session.user.id}
              token={session.token}
              loading={loadingChatId === activeChatId}
              onBack={() => {
                setActive(null)
                setActiveChat(null)
              }}
              onError={setError}
              error={error}
            />
          </section>
        </section>
        <VideoCallOverlay />
      </main>
    </VideoCallProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>,
)
