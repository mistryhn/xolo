import { useCallback, useEffect, useState } from 'react'
import type { CallNotesOffReason, CallNotesState, CallNotesStatus } from '@xolo/protocol'
import { socket } from '../../../lib/socket'

const ACK_TIMEOUT_MS = 5000

type CallNotesView = {
  callId: string | null
  status: CallNotesStatus
  changedBy: string | null
  reason: CallNotesOffReason | null
  // True once notes were on during this call, so notes will be posted when it ends.
  recorded: boolean
  pending: boolean
  error: string | null
}

export type CallNotesController = CallNotesView & {
  start: () => void
  stop: () => void
}

function initialNotes(callId: string | null): CallNotesView {
  return {
    callId,
    status: 'off',
    changedBy: null,
    reason: null,
    recorded: false,
    pending: false,
    error: null,
  }
}

export function useCallNotes(callId: string | null): CallNotesController {
  const [stored, setStored] = useState(() => initialNotes(callId))
  // State belongs to one call, so a new call starts fresh without an effect to reset it.
  const current = stored.callId === callId ? stored : initialNotes(callId)

  const update = useCallback(
    (change: (value: CallNotesView) => Partial<CallNotesView>) =>
      setStored((value) => {
        const base = value.callId === callId ? value : initialNotes(callId)
        return { ...base, ...change(base) }
      }),
    [callId],
  )

  useEffect(() => {
    if (!callId) return
    const receiveState = (data: CallNotesState) => {
      if (data.callId !== callId) return
      update((value) => ({
        status: data.status,
        changedBy: data.changedBy,
        reason: data.reason,
        error: null,
        recorded: value.recorded || data.status === 'on',
      }))
    }
    socket.on('call-notes:state', receiveState)
    return () => {
      socket.off('call-notes:state', receiveState)
    }
  }, [callId, update])

  const send = useCallback(
    (event: 'call-notes:start' | 'call-notes:stop') => {
      if (!callId) return
      update(() => ({ pending: true, error: null }))
      socket.timeout(ACK_TIMEOUT_MS).emit(event, { callId }, (error, result) =>
        update(() => ({
          pending: false,
          error: error
            ? 'Call notes did not respond. Check your connection and try again.'
            : 'error' in result
              ? result.error
              : null,
        })),
      )
    },
    [callId, update],
  )

  const start = useCallback(() => send('call-notes:start'), [send])
  const stop = useCallback(() => send('call-notes:stop'), [send])

  return { ...current, start, stop }
}
