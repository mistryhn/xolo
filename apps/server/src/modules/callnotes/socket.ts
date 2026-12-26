import type { Server, Socket } from 'socket.io'
import {
  callNotesInputSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@xolo/protocol'
import { env } from '../../config/env.js'
import { getActiveCall } from '../chat/socket.js'
import { subtitleLanguageFor, subtitlesAreOn } from '../subtitles/socket.js'
import { startNotes, stopNotes } from './recorder.js'

type NotesServer = Server<ClientToServerEvents, ServerToClientEvents>
type XoloSocket = Socket<ClientToServerEvents, ServerToClientEvents> & {
  data: { userId: string }
}

function connectedCall(callId: string, userId: string) {
  const call = getActiveCall(callId)
  if (!call?.accepted || (call.callerId !== userId && call.calleeId !== userId)) return undefined
  return call
}

export function registerCallNotesSocket(io: NotesServer, socket: XoloSocket) {
  const userId = socket.data.userId

  socket.on('call-notes:start', (data, ack) => {
    const input = callNotesInputSchema.safeParse(data)
    if (!input.success) return ack({ error: 'Invalid call' })
    if (!env.CALL_NOTES_ENABLED) return ack({ error: 'Call notes are not available' })
    const call = connectedCall(input.data.callId, userId)
    if (!call) return ack({ error: 'Call notes are only available during a connected call' })
    // Both people already agreed to have their speech transcribed when subtitles went on.
    if (!subtitlesAreOn(call.callId))
      return ack({ error: 'Turn on subtitles first. Notes are written from the subtitles.' })
    ack(startNotes(io, call, userId, subtitleLanguageFor(call.callId, userId) ?? 'English'))
  })

  socket.on('call-notes:stop', (data, ack) => {
    const input = callNotesInputSchema.safeParse(data)
    if (!input.success) return ack({ error: 'Invalid call' })
    const call = connectedCall(input.data.callId, userId)
    if (!call) return ack({ error: 'This call is no longer active' })
    stopNotes(io, call, userId, 'stopped')
    ack({ ok: true })
  })
}
