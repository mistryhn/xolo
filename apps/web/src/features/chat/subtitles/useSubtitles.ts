import { useCallback, useEffect, useState } from 'react'
import type {
  SubtitleLine,
  SubtitleOffReason,
  SubtitleState,
  SubtitleStatus,
  SupportedLanguage,
} from '@xolo/protocol'
import { socket } from '../../../lib/socket'
import { readPreferredLanguage, savePreferredLanguage } from '../../../lib/languagePreference'
import { useSubtitleCapture } from './useSubtitleCapture'

// A few lines are kept so late arrivals can be put back in order; only the newest are shown.
const MAX_LINES = 6
const ACK_TIMEOUT_MS = 5000

export type ShownSubtitleLine = SubtitleLine & { receivedAt: number }

type CallSubtitles = {
  callId: string | null
  status: SubtitleStatus
  changedBy: string | null
  reason: SubtitleOffReason | null
  lines: ShownSubtitleLine[]
  error: string | null
  pending: boolean
}

export type SubtitlesController = CallSubtitles & {
  language: SupportedLanguage
  request: () => void
  respond: (allow: boolean) => void
  stop: () => void
  setLanguage: (language: SupportedLanguage) => void
}

function initialSubtitles(callId: string | null): CallSubtitles {
  return {
    callId,
    status: 'off',
    changedBy: null,
    reason: null,
    lines: [],
    error: null,
    pending: false,
  }
}

export function useSubtitles({
  callId,
  active,
  stream,
}: {
  callId: string | null
  active: boolean
  stream: MediaStream | null
}): SubtitlesController {
  const [stored, setStored] = useState(() => initialSubtitles(callId))
  const [language, setLanguageState] = useState(readPreferredLanguage)
  // State belongs to one call, so a new call starts fresh without an effect to reset it.
  const current = stored.callId === callId ? stored : initialSubtitles(callId)

  const update = useCallback(
    (change: (value: CallSubtitles) => Partial<CallSubtitles>) =>
      setStored((value) => {
        const base = value.callId === callId ? value : initialSubtitles(callId)
        return { ...base, ...change(base) }
      }),
    [callId],
  )

  useEffect(() => {
    if (!callId) return
    const receiveState = (data: SubtitleState) => {
      if (data.callId !== callId) return
      update(() => ({
        status: data.status,
        changedBy: data.changedBy,
        reason: data.reason,
        error: null,
        ...(data.status === 'off' ? { lines: [] } : {}),
      }))
    }
    const receiveLine = (line: SubtitleLine) => {
      if (line.callId !== callId) return
      const shown = { ...line, receivedAt: Date.now() }
      update((value) => ({
        lines: [...value.lines.filter((item) => item.seq !== line.seq), shown]
          .sort((a, b) => a.seq - b.seq)
          .slice(-MAX_LINES),
      }))
    }
    socket.on('subtitles:state', receiveState)
    socket.on('subtitles:line', receiveLine)
    return () => {
      socket.off('subtitles:state', receiveState)
      socket.off('subtitles:line', receiveLine)
    }
  }, [callId, update])

  const capture = useSubtitleCapture({
    callId,
    stream,
    enabled: active && current.status === 'on',
  })

  const finishRequest = useCallback(
    (error: Error | null, result?: { ok: true } | { error: string }) =>
      update(() => ({
        pending: false,
        error: error
          ? 'Subtitles did not respond. Check your connection and try again.'
          : result && 'error' in result
            ? result.error
            : null,
      })),
    [update],
  )

  const request = useCallback(() => {
    if (!callId) return
    update(() => ({ pending: true, error: null }))
    socket
      .timeout(ACK_TIMEOUT_MS)
      .emit('subtitles:request', { callId, language }, (error, result) =>
        finishRequest(error, result),
      )
  }, [callId, finishRequest, language, update])

  const respond = useCallback(
    (allow: boolean) => {
      if (!callId) return
      update(() => ({ pending: true, error: null }))
      socket
        .timeout(ACK_TIMEOUT_MS)
        .emit('subtitles:consent', { callId, allow, language }, (error, result) =>
          finishRequest(error, result),
        )
    },
    [callId, finishRequest, language, update],
  )

  const stop = useCallback(() => {
    if (callId) socket.emit('subtitles:stop', { callId })
  }, [callId])

  const status = current.status
  const setLanguage = useCallback(
    (next: SupportedLanguage) => {
      setLanguageState(next)
      savePreferredLanguage(next)
      if (callId && status !== 'off') socket.emit('subtitles:language', { callId, language: next })
    },
    [callId, status],
  )

  return {
    ...current,
    error: current.error ?? capture.error,
    language,
    request,
    respond,
    stop,
    setLanguage,
  }
}
