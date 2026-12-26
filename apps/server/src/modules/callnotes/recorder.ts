import type { Server } from 'socket.io'
import type {
  CallNotesOffReason,
  CallNotesState,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@xolo/protocol'
import { env } from '../../config/env.js'
import { onCallEnded, type ActiveCall } from '../chat/socket.js'
import { enqueueCallNotes } from './queue.js'
import {
  createCallSession,
  markSessionEnded,
  saveTranscriptLine,
  type NewTranscriptLine,
} from './service.js'

type NotesServer = Server<ClientToServerEvents, ServerToClientEvents>

// Whether notes are on is kept in memory, like the call itself. Saved lines live in the
// database so the notes job can read them after the call.
type Recording = {
  on: boolean
  // Phrases that ended before notes were turned on (again) are not saved.
  onSince: number
  lineCount: number
  // Creating the session row. Lines wait for it before they are saved.
  ready: Promise<void>
  // Lines still being written, so the notes job never starts before the last one is saved.
  saving: Set<Promise<void>>
}

const recordings = new Map<string, Recording>()

onCallEnded((call) => {
  const recording = recordings.get(call.callId)
  if (!recording) return
  recordings.delete(call.callId)
  void finishRecording(call.callId, recording).catch((error) =>
    console.error('[call-notes] could not queue notes', { callId: call.callId, error }),
  )
})

async function finishRecording(callId: string, recording: Recording) {
  try {
    await recording.ready
  } catch {
    return // The session row was never created, so there is nothing to write notes from.
  }
  await Promise.allSettled([...recording.saving])
  await markSessionEnded(callId)
  await enqueueCallNotes(callId)
  console.info('[call-notes] call ended, notes queued', { callId, lines: recording.lineCount })
}

function emitState(io: NotesServer, call: Readonly<ActiveCall>, state: CallNotesState) {
  io.to(`user:${call.callerId}`).to(`user:${call.calleeId}`).emit('call-notes:state', state)
}

function createRecording(
  io: NotesServer,
  call: Readonly<ActiveCall>,
  userId: string,
  language: string,
) {
  const recording: Recording = {
    on: false,
    onSince: 0,
    lineCount: 0,
    saving: new Set(),
    ready: createCallSession({
      id: call.callId,
      chatId: call.chatId,
      startedBy: userId,
      language,
    }),
  }
  recordings.set(call.callId, recording)
  recording.ready.catch((error) => {
    console.error('[call-notes] could not create session', { callId: call.callId, error })
    if (recordings.get(call.callId) !== recording) return
    recordings.delete(call.callId)
    emitState(io, call, { callId: call.callId, status: 'off', changedBy: null, reason: 'error' })
  })
  return recording
}

export function isTakingNotes(callId: string) {
  return recordings.get(callId)?.on ?? false
}

// Either person can turn notes on; both see it. The first person to turn them on decides
// the notes language and is shown as the author of the notes message.
export function startNotes(
  io: NotesServer,
  call: Readonly<ActiveCall>,
  userId: string,
  language: string,
): { ok: true } | { error: string } {
  const existing = recordings.get(call.callId)
  if (existing?.on) return { error: 'Call notes are already on' }
  if (existing && existing.lineCount >= env.CALL_NOTES_MAX_LINES)
    return { error: 'This call has reached its notes limit' }
  const recording = existing ?? createRecording(io, call, userId, language)
  recording.on = true
  recording.onSince = Date.now()
  emitState(io, call, { callId: call.callId, status: 'on', changedBy: userId, reason: null })
  console.info('[call-notes] started', { callId: call.callId, userId })
  return { ok: true }
}

// Stops saving new lines. What was already saved is still turned into notes when the call ends.
export function stopNotes(
  io: NotesServer,
  call: Readonly<ActiveCall>,
  changedBy: string | null,
  reason: CallNotesOffReason,
) {
  const recording = recordings.get(call.callId)
  if (!recording?.on) return
  recording.on = false
  emitState(io, call, { callId: call.callId, status: 'off', changedBy, reason })
  console.info('[call-notes] stopped', { callId: call.callId, changedBy, reason })
}

// Called by subtitles for every transcribed phrase.
export function recordLine(io: NotesServer, call: Readonly<ActiveCall>, line: NewTranscriptLine) {
  const recording = recordings.get(call.callId)
  if (!recording?.on || line.spokenAt.getTime() < recording.onSince) return
  recording.lineCount++
  if (recording.lineCount >= env.CALL_NOTES_MAX_LINES) stopNotes(io, call, null, 'limit')
  const task = recording.ready
    .then(() => saveTranscriptLine(call.callId, line))
    .catch((error) =>
      console.error('[call-notes] could not save line', { callId: call.callId, error }),
    )
  recording.saving.add(task)
  void task.finally(() => recording.saving.delete(task))
}
