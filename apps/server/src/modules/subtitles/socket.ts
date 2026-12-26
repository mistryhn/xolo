import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Server, Socket } from 'socket.io'
import {
  subtitleAudioFormat,
  subtitleCallSchema,
  subtitleConsentSchema,
  subtitleLanguageInputSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type SubtitleLine,
  type SubtitleState,
  type SupportedLanguage,
} from '@xolo/protocol'
import { env } from '../../config/env.js'
import { getActiveCall, onCallEnded, type ActiveCall } from '../chat/socket.js'
import { recordLine, stopNotes } from '../callnotes/recorder.js'
import { PhraseBuffers, audioDurationMs, pcmToWav } from './audio.js'
import { transcribePhrase } from './transcribe.js'

type SubtitleServer = Server<ClientToServerEvents, ServerToClientEvents>
type XoloSocket = Socket<ClientToServerEvents, ServerToClientEvents> & {
  data: { userId: string }
}

// Subtitles live in memory only. Lines are saved only while call notes are on
// (see callnotes/recorder.ts).
type SubtitleSession = {
  status: 'requested' | 'on'
  requestedBy: string
  // Each person's chosen language; the other person's speech is translated into it.
  languages: Map<string, SupportedLanguage>
  seq: number
  failures: number
  // Answer timeout while requested, time limit while on.
  timer: NodeJS.Timeout
}

const REQUEST_TIMEOUT_MS = 30_000
const MAX_CONSECUTIVE_FAILURES = 3
// Real time is 10 frames per second; allow bursts when a phrase is first confirmed.
const FRAME_BURST = 40
const FRAMES_PER_SECOND = 15

const sessions = new Map<string, SubtitleSession>()
// Keyed by `${callId}:${socketId}`: each connected browser is one speaker's audio stream.
const phrases = new PhraseBuffers()
let debugPhraseCount = 0

onCallEnded((call) => {
  const session = sessions.get(call.callId)
  if (session) clearTimeout(session.timer)
  sessions.delete(call.callId)
  phrases.drop((key) => key.startsWith(`${call.callId}:`))
})

// Call notes are written from subtitle lines, so they need subtitles to be on.
export function subtitlesAreOn(callId: string) {
  return sessions.get(callId)?.status === 'on'
}

export function subtitleLanguageFor(callId: string, userId: string) {
  return sessions.get(callId)?.languages.get(userId)
}

function participantCall(callId: string, userId: string) {
  const call = getActiveCall(callId)
  if (!call?.accepted || (call.callerId !== userId && call.calleeId !== userId)) return undefined
  return call
}

function emitState(io: SubtitleServer, call: Readonly<ActiveCall>, state: SubtitleState) {
  io.to(`user:${call.callerId}`).to(`user:${call.calleeId}`).emit('subtitles:state', state)
}

function emitLine(io: SubtitleServer, call: Readonly<ActiveCall>, line: SubtitleLine) {
  io.to(`user:${call.callerId}`).to(`user:${call.calleeId}`).emit('subtitles:line', line)
}

function endSession(
  io: SubtitleServer,
  callId: string,
  reason: NonNullable<SubtitleState['reason']>,
  changedBy: string | null,
) {
  const session = sessions.get(callId)
  if (!session) return
  clearTimeout(session.timer)
  sessions.delete(callId)
  phrases.drop((key) => key.startsWith(`${callId}:`))
  const call = getActiveCall(callId)
  if (call) {
    emitState(io, call, { callId, status: 'off', changedBy, reason })
    stopNotes(io, call, changedBy, 'subtitles-off')
  }
  console.info('[subtitles] stopped', { callId, reason, changedBy })
}

function turnOn(
  io: SubtitleServer,
  call: Readonly<ActiveCall>,
  session: SubtitleSession,
  userId: string,
  language: SupportedLanguage,
) {
  clearTimeout(session.timer)
  session.languages.set(userId, language)
  session.status = 'on'
  session.timer = setTimeout(
    () => endSession(io, call.callId, 'limit', null),
    env.CALL_SUBTITLES_MAX_MINUTES * 60_000,
  )
  emitState(io, call, { callId: call.callId, status: 'on', changedBy: userId, reason: null })
  console.info('[subtitles] started', { callId: call.callId })
}

function toBuffer(chunk: unknown) {
  if (Buffer.isBuffer(chunk)) return chunk
  if (chunk instanceof ArrayBuffer) return Buffer.from(chunk)
  if (chunk instanceof Uint8Array) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.length)
  return null
}

async function saveDebugPhrase(callId: string, userId: string, pcm: Buffer) {
  if (!env.CALL_SUBTITLES_DEBUG_AUDIO_DIR) return
  const dir = path.resolve(env.CALL_SUBTITLES_DEBUG_AUDIO_DIR, callId)
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, `${Date.now()}-${++debugPhraseCount}-${userId}.wav`)
  await writeFile(file, pcmToWav(pcm))
  console.info('[subtitles] saved debug phrase', {
    callId,
    userId,
    durationMs: audioDurationMs(pcm.length),
    file,
  })
}

async function handlePhrase(io: SubtitleServer, callId: string, speakerId: string, pcm: Buffer) {
  const session = sessions.get(callId)
  const call = getActiveCall(callId)
  if (!session || session.status !== 'on' || !call) return
  const listenerId = call.callerId === speakerId ? call.calleeId : call.callerId
  const targetLanguage = session.languages.get(listenerId) ?? 'English'
  // Numbered when the phrase ends, so browsers can order lines that finish out of order.
  const seq = session.seq++
  const spokenAt = new Date()
  void saveDebugPhrase(callId, speakerId, pcm).catch((error) =>
    console.error('[subtitles] debug save failed', { callId, error }),
  )

  try {
    const result = await transcribePhrase(pcm, targetLanguage)
    // Subtitles may have been turned off (or off and on again) while Gemini was working.
    if (sessions.get(callId) !== session) return
    session.failures = 0
    if (!result?.text) return
    emitLine(io, call, {
      callId,
      seq,
      speakerId,
      text: result.text,
      language: result.language || 'Unknown',
      translated: result.translated || result.text,
      targetLanguage,
    })
    // Saved only while call notes are on.
    recordLine(io, call, {
      speakerId,
      text: result.text,
      language: result.language || 'Unknown',
      spokenAt,
    })
  } catch (error) {
    console.error('[subtitles] transcription failed', {
      callId,
      speakerId,
      error: error instanceof Error ? error.message : error,
    })
    if (sessions.get(callId) !== session) return
    session.failures++
    if (session.failures >= MAX_CONSECUTIVE_FAILURES) endSession(io, callId, 'error', null)
  }
}

export function registerSubtitleSocket(io: SubtitleServer, socket: XoloSocket) {
  const userId = socket.data.userId
  const keyFor = (callId: string) => `${callId}:${socket.id}`
  const finishPhrase = (callId: string, pcm: Buffer | null) => {
    if (!pcm) return
    void handlePhrase(io, callId, userId, pcm).catch((error) =>
      console.error('[subtitles] phrase failed', { callId, userId, error }),
    )
  }

  let frameTokens = FRAME_BURST
  let lastRefill = Date.now()
  const allowFrame = () => {
    const now = Date.now()
    frameTokens = Math.min(
      FRAME_BURST,
      frameTokens + ((now - lastRefill) / 1000) * FRAMES_PER_SECOND,
    )
    lastRefill = now
    if (frameTokens < 1) return false
    frameTokens--
    return true
  }

  socket.on('subtitles:request', (data, ack) => {
    const input = subtitleLanguageInputSchema.safeParse(data)
    if (!input.success) return ack({ error: 'Choose a supported subtitle language' })
    if (!env.CALL_SUBTITLES_ENABLED) return ack({ error: 'Subtitles are not available' })
    const call = participantCall(input.data.callId, userId)
    if (!call) return ack({ error: 'Subtitles are only available during a connected call' })

    const existing = sessions.get(call.callId)
    if (existing?.status === 'on') return ack({ error: 'Subtitles are already on' })
    if (existing && existing.requestedBy !== userId) {
      // Both people asked at the same time, so this request also counts as agreeing.
      turnOn(io, call, existing, userId, input.data.language)
      return ack({ ok: true })
    }
    if (existing) {
      existing.languages.set(userId, input.data.language)
      return ack({ ok: true })
    }

    sessions.set(call.callId, {
      status: 'requested',
      requestedBy: userId,
      languages: new Map([[userId, input.data.language]]),
      seq: 0,
      failures: 0,
      timer: setTimeout(() => endSession(io, call.callId, 'timeout', null), REQUEST_TIMEOUT_MS),
    })
    emitState(io, call, {
      callId: call.callId,
      status: 'requested',
      changedBy: userId,
      reason: null,
    })
    ack({ ok: true })
  })

  socket.on('subtitles:consent', (data, ack) => {
    const input = subtitleConsentSchema.safeParse(data)
    if (!input.success)
      return ack({ error: input.error.issues[0]?.message ?? 'Invalid subtitle answer' })
    const call = participantCall(input.data.callId, userId)
    const session = call && sessions.get(call.callId)
    if (!call || session?.status !== 'requested' || session.requestedBy === userId)
      return ack({ error: 'There is no subtitle request to answer' })

    if (!input.data.allow || !input.data.language) {
      endSession(io, call.callId, 'declined', userId)
      return ack({ ok: true })
    }
    turnOn(io, call, session, userId, input.data.language)
    ack({ ok: true })
  })

  socket.on('subtitles:language', (data) => {
    const input = subtitleLanguageInputSchema.safeParse(data)
    if (!input.success) return
    const call = participantCall(input.data.callId, userId)
    const session = call && sessions.get(call.callId)
    // Only someone who has already agreed has a language to change.
    if (session?.languages.has(userId)) session.languages.set(userId, input.data.language)
  })

  socket.on('subtitles:stop', (data) => {
    const input = subtitleCallSchema.safeParse(data)
    if (!input.success) return
    const call = participantCall(input.data.callId, userId)
    if (call && sessions.has(call.callId)) endSession(io, call.callId, 'stopped', userId)
  })

  socket.on('subtitles:audio', (data) => {
    const input = subtitleCallSchema.safeParse(data)
    const chunk = toBuffer(data?.chunk)
    if (!input.success || !chunk) return
    // 16-bit samples are 2 bytes each, so a valid frame always has an even length.
    if (!chunk.length || chunk.length > subtitleAudioFormat.maxFrameBytes || chunk.length % 2)
      return
    const { callId } = input.data
    if (sessions.get(callId)?.status !== 'on' || !participantCall(callId, userId)) return
    if (!allowFrame()) return
    finishPhrase(callId, phrases.append(keyFor(callId), chunk))
  })

  socket.on('subtitles:flush', (data) => {
    const input = subtitleCallSchema.safeParse(data)
    if (!input.success) return
    finishPhrase(input.data.callId, phrases.take(keyFor(input.data.callId)))
  })

  socket.on('disconnect', () => {
    phrases.drop((key) => key.endsWith(`:${socket.id}`))
  })
}
