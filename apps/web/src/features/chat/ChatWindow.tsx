import { Fragment, useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useChatStore } from '../../store/chatStore'
import { usePresenceStore } from '../../store/presenceStore'
import { formatLastSeen, formatMessageDay, isSameDay } from '../../lib/dates'
import { socket } from '../../lib/socket'
import { fetchWithRetry } from '../../lib/fetchWithRetry'
import { enqueueMessage } from '../../lib/messageQueue'
import { postAi } from '../../lib/aiClient'
import {
  isSupportedLanguage,
  readPreferredLanguage,
  savePreferredLanguage,
} from '../../lib/languagePreference'
import { useVideoCall } from './useVideoCall'
import type {
  ActionItem,
  AssistantSource,
  Attachment,
  RewriteTone,
  SearchResult,
} from '@xolo/protocol'
import { supportedLanguages } from '@xolo/protocol'
import { MediaImage } from './MediaImage'
import { CallNotesCard } from './callnotes/CallNotesCard'
const api = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_IMAGES = 3

type SelectedImage = { id: string; file: File; previewUrl: string }

type AssistantState = {
  chatId: string
  question: string
  answer: string
  sources: AssistantSource[]
  citedSourceNumbers: number[]
  streaming: boolean
  requestId: string | null
  error: string | null
}

function getCitedSourceNumbers(answer: string, sourceCount: number) {
  const numbers = new Set<number>()
  for (const match of answer.matchAll(/\[(\d+)\]/g)) {
    const number = Number(match[1])
    if (number >= 1 && number <= sourceCount) numbers.add(number)
  }
  return [...numbers].sort((a, b) => a - b)
}

export function ChatWindow({
  title,
  otherUserId,
  currentUserId,
  token,
  loading,
  onBack,
  onError,
  error,
}: {
  title: string
  otherUserId: string
  currentUserId: string
  token: string
  loading: boolean
  onBack: () => void
  onError: (message: string) => void
  error: string
}) {
  const { activeChatId, messages, add, applyReaction } = useChatStore()
  const { startCall, call, busyMessage } = useVideoCall()
  const online = usePresenceStore((state) => state.presenceByUser[otherUserId]?.online ?? false)
  const lastSeenAt = usePresenceStore(
    (state) => state.presenceByUser[otherUserId]?.lastSeenAt ?? null,
  )
  const typingKey = activeChatId && otherUserId ? `${activeChatId}:${otherUserId}` : ''
  const typingState = usePresenceStore((state) =>
    typingKey ? state.typingByChat[typingKey] : undefined,
  )
  const setTyping = usePresenceStore((state) => state.setTyping)
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [selectedImages, setSelectedImages] = useState<SelectedImage[]>([])
  const [suggestionState, setSuggestionState] = useState<{ chatId: string; items: string[] }>({
    chatId: '',
    items: [],
  })
  const suggestions =
    activeChatId && suggestionState.chatId === activeChatId ? suggestionState.items : []
  const [suggesting, setSuggesting] = useState(false)
  const [rewriting, setRewriting] = useState(false)
  const [rewriteTone, setRewriteTone] = useState<RewriteTone>('casual')
  const [composing, setComposing] = useState(false)
  const [targetLanguage, setTargetLanguage] = useState<string>(readPreferredLanguage)
  const [translatingDraft, setTranslatingDraft] = useState(false)
  const [translations, setTranslations] = useState<Record<string, string>>({})
  const [translatingKey, setTranslatingKey] = useState<string | null>(null)
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [summaryState, setSummaryState] = useState<{ chatId: string; text: string } | null>(null)
  const [summarizing, setSummarizing] = useState(false)
  const summary = activeChatId && summaryState?.chatId === activeChatId ? summaryState.text : null
  const [actionItemsState, setActionItemsState] = useState<{
    chatId: string
    items: ActionItem[]
  } | null>(null)
  const [extractingActionItems, setExtractingActionItems] = useState(false)
  const actionItems =
    activeChatId && actionItemsState?.chatId === activeChatId ? actionItemsState.items : null
  const [chatSearchState, setChatSearchState] = useState<{
    chatId: string
    query: string
    results: SearchResult[] | null
  } | null>(null)
  const chatSearchOpen = Boolean(activeChatId && chatSearchState?.chatId === activeChatId)
  const chatSearchQuery =
    activeChatId && chatSearchState?.chatId === activeChatId ? chatSearchState.query : ''
  const chatSearchResults =
    activeChatId && chatSearchState?.chatId === activeChatId ? chatSearchState.results : null
  const [chatSearching, setChatSearching] = useState(false)
  const [assistantState, setAssistantState] = useState<AssistantState | null>(null)
  const assistant = activeChatId && assistantState?.chatId === activeChatId ? assistantState : null
  const assistantOpen = Boolean(assistant)
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const selectedImagesRef = useRef<SelectedImage[]>([])
  const typingActive = useRef(false)
  const lastTypingSent = useRef(0)
  const assistantRequestRef = useRef<string | null>(null)
  const partnerTyping = typingState?.typing ?? false
  const typingUpdatedAt = typingState?.updatedAt ?? 0

  useEffect(() => {
    selectedImagesRef.current = selectedImages
  }, [selectedImages])

  useEffect(
    () => () => {
      selectedImagesRef.current.forEach((image) => URL.revokeObjectURL(image.previewUrl))
      selectedImagesRef.current = []
    },
    [],
  )

  const clearSelectedImages = useCallback(() => {
    setSelectedImages((current) => {
      current.forEach((image) => URL.revokeObjectURL(image.previewUrl))
      return []
    })
  }, [])

  const uploadImage = useCallback(
    async (file: File): Promise<Attachment> => {
      const formData = new FormData()
      formData.append('file', file)
      const response = await fetchWithRetry(`${api}/api/uploads`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: formData,
        timeout: 30000,
        retries: 0,
      })
      const json = await response.json().catch(() => null)
      if (!response.ok) throw new Error(json?.error?.message ?? 'Could not upload image')
      if (!json?.data) throw new Error('Image upload returned no data')
      return json.data as Attachment
    },
    [token],
  )

  const addSelectedImages = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? [])
      event.target.value = ''
      if (!files.length) return
      const remaining = MAX_IMAGES - selectedImages.length
      if (remaining <= 0) {
        onError(`You can attach up to ${MAX_IMAGES} images`)
        return
      }
      const accepted: SelectedImage[] = []
      let message = ''
      for (const file of files) {
        if (accepted.length >= remaining) {
          message = `You can attach up to ${MAX_IMAGES} images`
          break
        }
        if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
          message = 'Only JPEG, PNG, and WebP images are supported'
          continue
        }
        if (file.size > MAX_IMAGE_BYTES) {
          message = 'Each image must be 5 MB or smaller'
          continue
        }
        accepted.push({
          id: crypto.randomUUID(),
          file,
          previewUrl: URL.createObjectURL(file),
        })
      }
      if (accepted.length) setSelectedImages((current) => [...current, ...accepted])
      if (message) onError(message)
      else if (accepted.length) onError('')
    },
    [onError, selectedImages.length],
  )

  const removeSelectedImage = useCallback((id: string) => {
    setSelectedImages((current) => {
      const target = current.find((image) => image.id === id)
      if (target) URL.revokeObjectURL(target.previewUrl)
      return current.filter((image) => image.id !== id)
    })
  }, [])

  const stopTyping = useCallback(() => {
    if (!activeChatId || !typingActive.current) return
    socket.emit('typing:stop', { chatId: activeChatId })
    typingActive.current = false
    lastTypingSent.current = 0
  }, [activeChatId])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => {
    if (!partnerTyping || !activeChatId || !otherUserId) return
    const timer = window.setTimeout(() => setTyping(activeChatId, otherUserId, false), 5_500)
    return () => window.clearTimeout(timer)
  }, [partnerTyping, typingUpdatedAt, activeChatId, otherUserId, setTyping])

  useEffect(
    () => () => {
      if (activeChatId && typingActive.current) socket.emit('typing:stop', { chatId: activeChatId })
      typingActive.current = false
      lastTypingSent.current = 0
    },
    [activeChatId],
  )

  useEffect(() => {
    const onStart = (data: { requestId: string; chatId: string; sources: AssistantSource[] }) => {
      if (assistantRequestRef.current !== data.requestId) return
      setAssistantState((current) =>
        current?.requestId === data.requestId
          ? { ...current, sources: data.sources, citedSourceNumbers: [], streaming: true }
          : current,
      )
    }
    const onChunk = (data: { requestId: string; text: string }) => {
      console.log('onChunk data==>', data)
      if (assistantRequestRef.current !== data.requestId) return
      setAssistantState((current) =>
        current?.requestId === data.requestId
          ? { ...current, answer: current.answer + data.text }
          : current,
      )
    }
    const onDone = (data: { requestId: string; answer: string; sources: AssistantSource[] }) => {
      console.log('onDone data==>', data)
      if (assistantRequestRef.current !== data.requestId) return
      assistantRequestRef.current = null
      setAssistantState((current) =>
        current?.requestId === data.requestId
          ? {
              ...current,
              answer: data.answer,
              sources: data.sources,
              citedSourceNumbers: getCitedSourceNumbers(data.answer, data.sources.length),
              streaming: false,
              requestId: null,
            }
          : current,
      )
    }
    const onError = (data: { requestId: string; message: string }) => {
      if (assistantRequestRef.current !== data.requestId) return
      assistantRequestRef.current = null
      setAssistantState((current) =>
        current?.requestId === data.requestId
          ? { ...current, streaming: false, requestId: null, error: data.message }
          : current,
      )
    }
    socket.on('ai:start', onStart)
    socket.on('ai:chunk', onChunk)
    socket.on('ai:done', onDone)
    socket.on('ai:error', onError)
    return () => {
      socket.off('ai:start', onStart)
      socket.off('ai:chunk', onChunk)
      socket.off('ai:done', onDone)
      socket.off('ai:error', onError)
    }
  }, [])

  useEffect(() => {
    return () => {
      const requestId = assistantRequestRef.current
      if (requestId) {
        socket.emit('ai:cancel', { requestId })
        assistantRequestRef.current = null
      }
      setAssistantState(null)
    }
  }, [activeChatId])

  const suggestReplies = useCallback(async () => {
    if (!activeChatId || suggesting) return
    const chatId = activeChatId
    setSuggesting(true)
    try {
      const data = await postAi<{ suggestions: string[] }>(
        `/api/chats/${chatId}/ai/suggestions`,
        token,
      )
      setSuggestionState({
        chatId,
        items: Array.isArray(data.suggestions) ? data.suggestions : [],
      })
      onError('')
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not suggest replies')
    } finally {
      setSuggesting(false)
    }
  }, [activeChatId, onError, suggesting, token])

  const rewriteDraft = useCallback(async () => {
    const text = body.trim()
    if (!text || rewriting) return
    setRewriting(true)
    try {
      const data = await postAi<{ text: string }>('/api/ai/rewrite', token, {
        text,
        tone: rewriteTone,
      })
      setBody(data.text)
      composer.current?.focus()
      onError('')
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not rewrite message')
    } finally {
      setRewriting(false)
    }
  }, [body, onError, rewriteTone, rewriting, token])

  const composeDraft = useCallback(async () => {
    const notes = body.trim()
    if (!notes || composing) return
    setComposing(true)
    try {
      const data = await postAi<{ text: string }>('/api/ai/compose', token, {
        notes,
        tone: rewriteTone,
      })
      setBody(data.text)
      composer.current?.focus()
      onError('')
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not compose message')
    } finally {
      setComposing(false)
    }
  }, [body, composing, onError, rewriteTone, token])

  const translateDraft = useCallback(async () => {
    const text = body.trim()
    if (!text || translatingDraft) return
    setTranslatingDraft(true)
    try {
      const data = await postAi<{ text: string }>('/api/ai/translate', token, {
        text,
        targetLanguage,
      })
      setBody(data.text)
      composer.current?.focus()
      onError('')
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not translate message')
    } finally {
      setTranslatingDraft(false)
    }
  }, [body, onError, targetLanguage, token, translatingDraft])

  const summarize = useCallback(async () => {
    if (!activeChatId || summarizing) return
    const chatId = activeChatId
    setSummarizing(true)
    try {
      const data = await postAi<{ summary: string }>(`/api/chats/${chatId}/ai/summary`, token)
      setSummaryState({ chatId, text: data.summary })
      onError('')
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not summarize chat')
    } finally {
      setSummarizing(false)
    }
  }, [activeChatId, onError, summarizing, token])

  const loadActionItems = useCallback(async () => {
    if (!activeChatId || extractingActionItems) return
    const chatId = activeChatId
    setExtractingActionItems(true)
    try {
      const data = await postAi<{ items: ActionItem[] }>(
        `/api/chats/${chatId}/ai/action-items`,
        token,
      )
      setActionItemsState({ chatId, items: Array.isArray(data.items) ? data.items : [] })
      onError('')
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not extract action items')
    } finally {
      setExtractingActionItems(false)
    }
  }, [activeChatId, extractingActionItems, onError, token])

  const searchChatMessages = useCallback(async () => {
    const query = chatSearchQuery.trim()
    if (!activeChatId || query.length < 2 || chatSearching) return
    const chatId = activeChatId
    setChatSearching(true)
    try {
      const data = await postAi<{ results: SearchResult[] }>(`/api/chats/${chatId}/search`, token, {
        query,
        limit: 10,
      })
      setChatSearchState({
        chatId,
        query: chatSearchQuery,
        results: Array.isArray(data.results) ? data.results : [],
      })
      onError('')
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Could not search chat')
    } finally {
      setChatSearching(false)
    }
  }, [activeChatId, chatSearchQuery, chatSearching, onError, token])

  const askAssistant = useCallback(() => {
    const question = assistant?.question.trim() ?? ''
    if (!activeChatId || question.length < 2 || assistant?.streaming) return
    const chatId = activeChatId
    const requestId = crypto.randomUUID()
    assistantRequestRef.current = requestId
    setAssistantState({
      chatId,
      question,
      answer: '',
      sources: [],
      citedSourceNumbers: [],
      streaming: true,
      requestId,
      error: null,
    })
    socket.emit('ai:ask', { chatId, requestId, question }, (result) => {
      if (!('error' in result) || assistantRequestRef.current !== requestId) return
      assistantRequestRef.current = null
      setAssistantState((current) =>
        current?.requestId === requestId
          ? { ...current, streaming: false, requestId: null, error: result.error }
          : current,
      )
    })
  }, [activeChatId, assistant])

  const stopAssistant = useCallback(() => {
    const requestId = assistant?.requestId ?? assistantRequestRef.current
    if (requestId) socket.emit('ai:cancel', { requestId })
    if (assistantRequestRef.current === requestId) assistantRequestRef.current = null
    setAssistantState((current) =>
      current && current.streaming ? { ...current, streaming: false, requestId: null } : current,
    )
  }, [assistant])

  const closeAssistant = useCallback(() => {
    const requestId = assistant?.requestId ?? assistantRequestRef.current
    if (requestId) socket.emit('ai:cancel', { requestId })
    if (assistantRequestRef.current === requestId) assistantRequestRef.current = null
    setAssistantState((current) => (current?.chatId === activeChatId ? null : current))
  }, [activeChatId, assistant])

  const jumpToMessage = useCallback((messageId: string) => {
    setHighlightedMessageId(messageId)
    document
      .getElementById(`message-${messageId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(
      () => setHighlightedMessageId((current) => (current === messageId ? null : current)),
      1800,
    )
  }, [])

  // Opened from the digest: jump to the earliest message the summary was based on.
  // Runs a frame later so it lands after the scroll-to-bottom for newly loaded history.
  const focusMessageIds = useChatStore((state) => state.focusMessageIds)
  const setFocusMessages = useChatStore((state) => state.setFocusMessages)
  useEffect(() => {
    if (!focusMessageIds?.length) return
    const target = messages.find((message) => focusMessageIds.includes(message.id))
    if (!target) return
    const frame = window.requestAnimationFrame(() => {
      setFocusMessages(null)
      jumpToMessage(target.id)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [focusMessageIds, messages, jumpToMessage, setFocusMessages])

  const toggleTranslation = useCallback(
    async (messageId: string, text: string) => {
      const key = `${messageId}:${targetLanguage}`
      if (translations[key]) {
        setTranslations((current) => {
          const next = { ...current }
          delete next[key]
          return next
        })
        return
      }
      setTranslatingKey(key)
      try {
        const data = await postAi<{ text: string }>('/api/ai/translate', token, {
          text,
          targetLanguage,
        })
        setTranslations((current) => ({ ...current, [key]: data.text }))
        onError('')
      } catch (cause) {
        onError(cause instanceof Error ? cause.message : 'Could not translate message')
      } finally {
        setTranslatingKey((current) => (current === key ? null : current))
      }
    },
    [onError, targetLanguage, token, translations],
  )

  if (!activeChatId)
    return (
      <section className="conversation-pane empty-conversation">
        <div className="empty-brand">X</div>
        <h2>Your conversations, all in one place</h2>
        <p>Select a chat or search for someone to start messaging.</p>
        {error && (
          <p className="chat-error" role="alert">
            {error}
          </p>
        )}
      </section>
    )

  return (
    <section className="conversation-pane">
      <header className="conversation-header">
        <button className="back-button" onClick={onBack} aria-label="Back to chats">
          ‹
        </button>
        <span className="avatar">{title.slice(0, 1).toUpperCase()}</span>
        <div className="conversation-identity">
          <strong>{title}</strong>
          <span
            className={`conversation-status ${
              partnerTyping ? 'typing' : online ? 'online' : 'offline'
            }`}
            aria-live="polite"
          >
            <span className="presence-dot" aria-hidden="true" />
            {partnerTyping ? 'typing…' : online ? 'Online' : formatLastSeen(lastSeenAt)}
          </span>
        </div>
        <button
          className="video-call-button"
          disabled={!activeChatId || !!call}
          onClick={() => activeChatId && startCall(activeChatId, title)}
          aria-label="Start video call"
          title="Start video call"
        >
          ◉ <span>Video call</span>
        </button>
        <button
          type="button"
          className={`chat-search-toggle ${chatSearchOpen ? 'active' : ''}`}
          onClick={() => {
            if (chatSearchOpen) {
              setChatSearchState(null)
            } else if (activeChatId) {
              setChatSearchState({ chatId: activeChatId, query: '', results: null })
            }
          }}
          aria-label="Search this chat"
          title="Search this chat"
        >
          <span>Search</span>
        </button>
        <button
          type="button"
          className={`chat-search-toggle ${assistantOpen ? 'active' : ''}`}
          onClick={() => {
            if (assistantOpen) {
              closeAssistant()
            } else if (activeChatId) {
              setAssistantState({
                chatId: activeChatId,
                question: '',
                answer: '',
                sources: [],
                citedSourceNumbers: [],
                streaming: false,
                requestId: null,
                error: null,
              })
            }
          }}
          aria-label="Ask AI about this chat"
          title="Ask AI about this chat"
        >
          <span>Ask AI</span>
        </button>
      </header>
      {busyMessage && (
        <p className="chat-error" role="alert">
          {busyMessage}
        </p>
      )}
      {chatSearchOpen && (
        <section className="chat-search-panel" aria-label="Search this chat">
          <form
            className="chat-search-form"
            onSubmit={(e) => {
              e.preventDefault()
              void searchChatMessages()
            }}
          >
            <input
              value={chatSearchQuery}
              onChange={(e) => {
                const value = e.target.value
                if (!activeChatId) return
                setChatSearchState((current) =>
                  current?.chatId === activeChatId
                    ? { ...current, query: value }
                    : { chatId: activeChatId, query: value, results: null },
                )
              }}
              placeholder="Search this chat by meaning…"
              maxLength={200}
              autoFocus
              aria-label="Search this chat"
            />
            <button
              type="submit"
              className="suggest-button"
              disabled={chatSearching || chatSearchQuery.trim().length < 2}
            >
              {chatSearching ? 'Searching…' : 'Search'}
            </button>
            <button
              type="button"
              className="suggest-button"
              onClick={() => setChatSearchState(null)}
            >
              Close
            </button>
          </form>
          {chatSearchResults && (
            <div className="chat-search-results">
              {chatSearchResults.length === 0 ? (
                <p>No matches found.</p>
              ) : (
                <ul>
                  {chatSearchResults.map((result) => {
                    const moderation = result.moderation
                    const flagged = Boolean(
                      moderation &&
                      (moderation.spam ||
                        moderation.scam ||
                        moderation.toxicity ||
                        moderation.harassment),
                    )
                    const hidden = flagged && !revealed[result.id]
                    return (
                      <li key={result.id}>
                        {hidden ? (
                          <div className="chat-search-result flagged">
                            <div className="chat-search-result-meta">
                              <strong>{result.alias}</strong>
                              <span>Flagged message</span>
                            </div>
                            <p>This result was hidden by AI moderation.</p>
                            <button
                              type="button"
                              className="suggest-button"
                              onClick={() =>
                                setRevealed((current) => ({ ...current, [result.id]: true }))
                              }
                            >
                              Show anyway
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="chat-search-result"
                            onClick={() => jumpToMessage(result.id)}
                          >
                            <div className="chat-search-result-meta">
                              <strong>{result.alias}</strong>
                              <span>{Math.round(result.similarity * 100)}% match</span>
                            </div>
                            <p>{result.body}</p>
                            <small>{new Date(result.createdAt).toLocaleString()}</small>
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      )}
      {assistant && (
        <section className="ai-assistant-panel" aria-label="Ask AI about this chat">
          <form
            className="chat-search-form"
            onSubmit={(e) => {
              e.preventDefault()
              askAssistant()
            }}
          >
            <input
              value={assistant.question}
              onChange={(e) => {
                const value = e.target.value
                setAssistantState((current) =>
                  current && current.chatId === activeChatId
                    ? { ...current, question: value }
                    : current,
                )
              }}
              placeholder="Ask about this chat…"
              maxLength={500}
              autoFocus
              disabled={assistant.streaming}
              aria-label="Ask AI about this chat"
            />
            {assistant.streaming ? (
              <button type="button" className="suggest-button" onClick={stopAssistant}>
                Stop
              </button>
            ) : (
              <button
                type="submit"
                className="suggest-button"
                disabled={assistant.question.trim().length < 2}
              >
                Ask
              </button>
            )}
            <button type="button" className="suggest-button" onClick={closeAssistant}>
              Close
            </button>
          </form>
          {assistant.error && (
            <p className="chat-error" role="alert">
              {assistant.error}
            </p>
          )}
          {assistant.streaming && !assistant.answer && (
            <p className="ai-assistant-note">Thinking…</p>
          )}
          {assistant.answer && (
            <div className="ai-assistant-answer" aria-live="polite">
              <p>{assistant.answer}</p>
            </div>
          )}
          {!assistant.streaming && assistant.citedSourceNumbers.length > 0 && (
            <div className="ai-assistant-sources">
              <strong>Sources</strong>
              <div className="ai-assistant-source-list">
                {assistant.citedSourceNumbers.map((number) => {
                  const source = assistant.sources[number - 1]
                  if (!source) return null
                  return (
                    <button
                      key={source.messageId}
                      type="button"
                      className="ai-assistant-source"
                      onClick={() => jumpToMessage(source.messageId)}
                      title={source.body}
                    >
                      <span>
                        [{number}] {source.alias}
                      </span>
                      <small>{source.body}</small>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      )}
      {summary && (
        <aside className="chat-summary" role="status">
          <div className="chat-summary-header">
            <strong>Chat summary</strong>
            <button
              type="button"
              className="chat-summary-close"
              onClick={() => setSummaryState(null)}
              aria-label="Close summary"
            >
              ×
            </button>
          </div>
          <p>{summary}</p>
        </aside>
      )}
      {actionItems && (
        <aside className="chat-summary chat-action-items" role="status">
          <div className="chat-summary-header">
            <strong>Action items</strong>
            <button
              type="button"
              className="chat-summary-close"
              onClick={() => setActionItemsState(null)}
              aria-label="Close action items"
            >
              ×
            </button>
          </div>
          {actionItems.length === 0 ? (
            <p>No action items found.</p>
          ) : (
            <ul className="action-item-list">
              {actionItems.map((item, index) => {
                const meta = [item.assignee, item.dueDate].filter(Boolean).join(' · ')
                return (
                  <li key={`${index}-${item.text}`}>
                    <span>{item.text}</span>
                    {meta && <small>{meta}</small>}
                  </li>
                )
              })}
            </ul>
          )}
        </aside>
      )}
      <div className="message-list">
        {loading && messages.length === 0 && <p className="thread-note">Loading messages...</p>}
        {!loading && messages.length === 0 && (
          <p className="thread-note">No messages yet. Say hello.</p>
        )}
        {messages.map((m, index) => {
          const own = String(m.senderId).toLowerCase() === String(currentUserId).toLowerCase()
          const heart = m.reactions?.find((reaction) => reaction.emoji === '❤️')
          const translationKey = `${m.id}:${targetLanguage}`
          const translated = translations[translationKey]
          const translatingMessage = translatingKey === translationKey
          const moderation = m.moderation
          const flagged = Boolean(
            moderation &&
            (moderation.spam || moderation.scam || moderation.toxicity || moderation.harassment),
          )
          const hidden = flagged && !revealed[m.id]
          const previous = messages[index - 1]
          const showDay =
            !previous || !isSameDay(new Date(previous.createdAt), new Date(m.createdAt))
          const dayDivider = showDay && (
            <div className="message-day">
              <span>{formatMessageDay(m.createdAt)}</span>
            </div>
          )
          if (m.kind === 'call_notes' && m.callNotes)
            return (
              <Fragment key={m.id}>
                {dayDivider}
                <article
                  id={`message-${m.id}`}
                  className={`message call-notes-message ${
                    highlightedMessageId === m.id ? 'message-highlighted' : ''
                  }`}
                >
                  <CallNotesCard notes={m.callNotes} author={m.alias} own={own} />
                </article>
              </Fragment>
            )
          return (
            <Fragment key={m.id}>
              {dayDivider}
              <article
                id={`message-${m.id}`}
                className={`message ${own ? 'sent' : 'received'} ${
                  highlightedMessageId === m.id ? 'message-highlighted' : ''
                }`}
                style={{ justifyContent: own ? 'flex-end' : 'flex-start' }}
              >
                <div
                  className="message-stack"
                  style={{
                    alignItems: own ? 'flex-end' : 'flex-start',
                    marginLeft: own ? 'auto' : 0,
                    marginRight: own ? 0 : 'auto',
                  }}
                >
                  <div className={`message-bubble ${hidden ? 'message-bubble-flagged' : ''}`}>
                    {!hidden && (m.attachments?.length ?? 0) > 0 && (
                      <span className="message-images">
                        {m.attachments!.map((attachment) => (
                          <MediaImage key={attachment.id} attachment={attachment} token={token} />
                        ))}
                      </span>
                    )}
                    {(hidden || m.body) && (
                      <span className="message-text">
                        {hidden ? 'Message hidden — possible spam or harmful content' : m.body}
                      </span>
                    )}
                    <time>
                      {new Date(m.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  </div>
                  {hidden && (
                    <div className="moderation-warning">
                      <span>
                        {moderation?.reason || 'This message was flagged by AI moderation.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRevealed((current) => ({ ...current, [m.id]: true }))}
                      >
                        Show anyway
                      </button>
                    </div>
                  )}
                  {translated && !hidden && (
                    <div className="message-translation">
                      <span>{translated}</span>
                    </div>
                  )}
                  <div className="message-reactions">
                    {heart && <span className="reaction-count">❤️ {heart.count}</span>}
                    <button
                      className={`reaction-button ${heart?.reactedByMe ? 'reacted' : ''}`}
                      aria-label={heart?.reactedByMe ? 'Remove heart reaction' : 'React with heart'}
                      title={heart?.reactedByMe ? 'Remove heart reaction' : 'React with heart'}
                      onClick={async () => {
                        try {
                          const response = await fetch(
                            `${api}/api/chats/${activeChatId}/messages/${m.id}/reactions`,
                            {
                              method: 'POST',
                              headers: {
                                'content-type': 'application/json',
                                authorization: `Bearer ${token}`,
                              },
                              body: JSON.stringify({ emoji: '❤️' }),
                            },
                          )
                          const json = await response.json()
                          if (!response.ok)
                            throw new Error(json.error?.message ?? 'Could not react')
                          applyReaction(
                            {
                              ...json.data,
                              userId: currentUserId,
                            },
                            currentUserId,
                          )
                          onError('')
                        } catch (cause) {
                          onError(cause instanceof Error ? cause.message : 'Could not react')
                        }
                      }}
                    >
                      {heart?.reactedByMe ? '♥' : '♡'}
                    </button>
                    <button
                      type="button"
                      className="translate-button"
                      onClick={() => void toggleTranslation(m.id, m.body)}
                      disabled={translatingMessage || hidden || !m.body.trim()}
                      title={`Translate to ${targetLanguage}`}
                    >
                      {translated
                        ? 'Hide translation'
                        : translatingMessage
                          ? 'Translating…'
                          : 'Translate'}
                    </button>
                  </div>
                </div>
              </article>
            </Fragment>
          )
        })}
        <div ref={bottom} />
      </div>
      <div className="ai-toolbar" aria-live="polite">
        <button
          type="button"
          className="suggest-button"
          onClick={() => void suggestReplies()}
          disabled={suggesting || messages.length === 0}
        >
          {suggesting ? 'Thinking…' : 'Suggest replies'}
        </button>
        <button
          type="button"
          className="suggest-button"
          onClick={() => void summarize()}
          disabled={summarizing || messages.length === 0}
        >
          {summarizing ? 'Summarizing…' : 'Summarize chat'}
        </button>
        <button
          type="button"
          className="suggest-button"
          onClick={() => void loadActionItems()}
          disabled={extractingActionItems || messages.length === 0}
        >
          {extractingActionItems ? 'Extracting…' : 'Action items'}
        </button>
        <div className="ai-controls">
          <select
            className="ai-select"
            value={rewriteTone}
            onChange={(e) => setRewriteTone(e.target.value as RewriteTone)}
            aria-label="Tone"
            disabled={rewriting || composing}
          >
            <option value="shorter">Shorter</option>
            <option value="friendlier">Friendlier</option>
            <option value="formal">Formal</option>
            <option value="casual">Casual</option>
          </select>
          <button
            type="button"
            className="suggest-button"
            onClick={() => void rewriteDraft()}
            disabled={!body.trim() || rewriting}
          >
            {rewriting ? 'Rewriting…' : 'Rewrite'}
          </button>
          <button
            type="button"
            className="suggest-button"
            onClick={() => void composeDraft()}
            disabled={!body.trim() || composing}
            title="Turn draft notes into a complete message"
          >
            {composing ? 'Composing…' : 'Compose'}
          </button>
        </div>
        <div className="ai-controls">
          <select
            className="ai-select"
            value={targetLanguage}
            onChange={(e) => {
              setTargetLanguage(e.target.value)
              if (isSupportedLanguage(e.target.value)) savePreferredLanguage(e.target.value)
            }}
            aria-label="Target language"
          >
            {supportedLanguages.map((language) => (
              <option key={language} value={language}>
                {language}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="suggest-button"
            onClick={() => void translateDraft()}
            disabled={!body.trim() || translatingDraft}
          >
            {translatingDraft ? 'Translating…' : 'Translate draft'}
          </button>
        </div>
        {suggestions.map((suggestion, index) => (
          <button
            key={`${index}-${suggestion}`}
            type="button"
            className="suggestion-chip"
            onClick={() => {
              setBody(suggestion)
              composer.current?.focus()
              onError('')
            }}
          >
            {suggestion}
          </button>
        ))}
      </div>
      {selectedImages.length > 0 && (
        <div className="composer-attachments">
          {selectedImages.map((image) => (
            <div key={image.id} className="composer-attachment">
              <img src={image.previewUrl} alt="Selected image preview" />
              <button
                type="button"
                onClick={() => removeSelectedImage(image.id)}
                disabled={sending}
                aria-label="Remove selected image"
                title="Remove image"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <form
        className="message-composer"
        onSubmit={async (e) => {
          e.preventDefault()
          const clientId = crypto.randomUUID()
          const text = body.trim()
          const hasImages = selectedImages.length > 0
          if ((!text && !hasImages) || sending) return
          stopTyping()
          setSending(true)
          try {
            const attachments = hasImages
              ? await Promise.all(selectedImages.map((image) => uploadImage(image.file)))
              : []
            const response = await fetchWithRetry(`${api}/api/chats/${activeChatId}/messages`, {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                body: text,
                clientId,
                attachmentIds: attachments.map((attachment) => attachment.id),
              }),
              timeout: 15000,
              retries: 1,
            })
            const json = await response.json()
            if (!response.ok) throw new Error(json.error?.message ?? 'Could not send message')
            if (json.data)
              add({ ...json.data, createdAt: new Date(json.data.createdAt).toISOString() })
            setBody('')
            clearSelectedImages()
            setSuggestionState({ chatId: activeChatId ?? '', items: [] })
            setSummaryState(null)
            setActionItemsState(null)
            onError('')
          } catch (cause) {
            if (!hasImages && (!navigator.onLine || !socket.connected)) {
              enqueueMessage({ chatId: activeChatId, body: text, clientId, token })
              onError('Message queued. It will send when connection is restored.')
              setBody('')
            } else {
              onError(cause instanceof Error ? cause.message : 'Could not send message')
            }
          } finally {
            setSending(false)
          }
        }}
      >
        <input
          ref={fileInputRef}
          className="composer-file-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={addSelectedImages}
          disabled={sending || selectedImages.length >= MAX_IMAGES}
        />
        <button
          type="button"
          className="attach-button"
          onClick={() => fileInputRef.current?.click()}
          disabled={sending || selectedImages.length >= MAX_IMAGES}
          aria-label="Attach images"
          title="Attach images"
        >
          +
        </button>
        <input
          ref={composer}
          value={body}
          maxLength={1000}
          onChange={(e) => {
            const value = e.target.value
            setBody(value)
            if (!activeChatId) return
            if (!value.trim()) {
              stopTyping()
              return
            }
            const now = Date.now()
            if (!typingActive.current || now - lastTypingSent.current > 2_000) {
              socket.emit('typing:start', { chatId: activeChatId })
              typingActive.current = true
              lastTypingSent.current = now
            }
          }}
          onBlur={stopTyping}
          aria-label="Message"
          placeholder="Type a message"
        />
        <button
          className="send-button"
          disabled={(!body.trim() && selectedImages.length === 0) || sending}
          aria-label="Send message"
        >
          {sending ? 'Sending' : 'Send'}
        </button>
      </form>
      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
