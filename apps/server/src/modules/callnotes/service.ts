import { and, asc, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import type {
  CallNotes,
  CallNotesContent,
  CallNotesSource,
  ServerToClientEvents,
} from '@xolo/protocol'
import { env } from '../../config/env.js'
import { db } from '../../db/drizzle.js'
import { callSessions, callTranscriptLines } from '../../db/schema/calls.js'
import { chatParticipants, chats, messages } from '../../db/schema/chats.js'
import { users } from '../../db/schema/users.js'
import { fallbackNotes, notesToText, writeNotesWithAi, type TranscriptLine } from './writer.js'

export type NotesMessage = Parameters<ServerToClientEvents['chat:message']>[0]
export type CallNotesResult =
  | { status: 'posted'; message: NotesMessage; memberIds: string[] }
  | { status: 'skipped'; reason: string }
export type NewTranscriptLine = {
  speakerId: string
  text: string
  language: string
  spokenAt: Date
}

const MINUTE_MS = 60 * 1000
// Calls last at most an hour, so a session still "recording" after this has lost its call
// (for example, the server restarted during the call).
const INTERRUPTED_AFTER_MS = 90 * MINUTE_MS
// A pending session that still has no notes by then is queued again.
const STUCK_AFTER_MS = 15 * MINUTE_MS

function skipped(reason: string): CallNotesResult {
  return { status: 'skipped', reason }
}

export async function createCallSession(input: {
  id: string
  chatId: string
  startedBy: string
  language: string
}) {
  await db.insert(callSessions).values(input).onConflictDoNothing()
}

export async function saveTranscriptLine(sessionId: string, line: NewTranscriptLine) {
  await db.insert(callTranscriptLines).values({ sessionId, ...line })
}

export async function markSessionEnded(sessionId: string) {
  await db
    .update(callSessions)
    .set({ status: 'pending', endedAt: new Date() })
    .where(and(eq(callSessions.id, sessionId), eq(callSessions.status, 'recording')))
}

// Finishes a session without notes and deletes what was said.
async function skipSession(sessionId: string) {
  await db.transaction(async (tx) => {
    await tx.update(callSessions).set({ status: 'skipped' }).where(eq(callSessions.id, sessionId))
    await tx.delete(callTranscriptLines).where(eq(callTranscriptLines.sessionId, sessionId))
  })
}

async function loadTranscript(sessionId: string): Promise<TranscriptLine[]> {
  return db
    .select({
      speakerId: callTranscriptLines.speakerId,
      speaker: users.name,
      text: callTranscriptLines.text,
      language: callTranscriptLines.language,
      spokenAt: callTranscriptLines.spokenAt,
    })
    .from(callTranscriptLines)
    .innerJoin(users, eq(users.id, callTranscriptLines.speakerId))
    .where(eq(callTranscriptLines.sessionId, sessionId))
    .orderBy(asc(callTranscriptLines.spokenAt), asc(callTranscriptLines.createdAt))
}

// Writes the notes for a finished call and posts them into its chat.
// With allowFallback false, an AI failure is thrown so the job can retry.
export async function createCallNotes(
  sessionId: string,
  options: { allowFallback: boolean },
): Promise<CallNotesResult> {
  const [session] = await db
    .select()
    .from(callSessions)
    .where(eq(callSessions.id, sessionId))
    .limit(1)
  if (!session) return skipped('unknown session')
  if (session.status !== 'pending') return skipped(`session is already ${session.status}`)

  const lines = await loadTranscript(sessionId)
  if (lines.length < env.CALL_NOTES_MIN_LINES) {
    await skipSession(sessionId)
    return skipped('not enough speech')
  }

  const [chat] = await db
    .select({ status: chats.status })
    .from(chats)
    .where(eq(chats.id, session.chatId))
    .limit(1)
  const members = await db
    .select({ userId: chatParticipants.userId, alias: chatParticipants.alias })
    .from(chatParticipants)
    .where(and(eq(chatParticipants.chatId, session.chatId), isNull(chatParticipants.leftAt)))
  const author = members.find((member) => member.userId === session.startedBy)
  if (!chat || chat.status === 'closed' || !author) {
    await skipSession(sessionId)
    return skipped('the chat or the note taker is gone')
  }

  const endedAt = session.endedAt ?? lines[lines.length - 1].spokenAt
  let content: CallNotesContent
  let source: CallNotesSource = 'ai'
  try {
    content = await writeNotesWithAi(lines, session.language)
  } catch (error) {
    if (!options.allowFallback) throw error
    console.error('[call-notes] AI notes failed, posting fallback', {
      sessionId,
      error: error instanceof Error ? error.message : error,
    })
    content = fallbackNotes(lines, session.startedAt, endedAt)
    source = 'fallback'
  }

  const notes: CallNotes = {
    ...content,
    callId: session.id,
    startedBy: session.startedBy,
    startedAt: session.startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    lineCount: lines.length,
    language: session.language,
    source,
  }
  // Posting the notes, finishing the session and deleting the transcript happen together.
  const message = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(messages)
      .values({
        chatId: session.chatId,
        senderId: session.startedBy,
        // The session id doubles as the client id, so a retried job cannot post twice.
        clientId: session.id,
        body: notesToText(notes),
        kind: 'call_notes',
        callNotes: notes,
      })
      .onConflictDoNothing()
      .returning()
    await tx
      .update(callSessions)
      .set({ status: 'done', ...(row ? { notesMessageId: row.id } : {}) })
      .where(eq(callSessions.id, sessionId))
    await tx.delete(callTranscriptLines).where(eq(callTranscriptLines.sessionId, sessionId))
    return row
  })
  if (!message) return skipped('notes were already posted')

  return {
    status: 'posted',
    memberIds: members.map((member) => member.userId),
    message: {
      id: message.id,
      chatId: message.chatId,
      body: message.body,
      alias: author.alias,
      senderId: message.senderId,
      createdAt: message.createdAt.toISOString(),
      clientId: message.clientId,
      attachments: [],
      kind: 'call_notes',
      callNotes: notes,
    },
  }
}

// Sessions to queue again: calls lost mid-way (such as a server restart) and jobs that
// never finished. Recent sessions are left alone because their call may still be running.
export async function findSessionsToRecover() {
  const now = Date.now()
  const lastLineAt = sql<Date>`coalesce(
    (select max(${callTranscriptLines.spokenAt}) from ${callTranscriptLines}
      where ${callTranscriptLines.sessionId} = ${callSessions.id}),
    ${callSessions.startedAt})`
  const interrupted = await db
    .update(callSessions)
    .set({ status: 'pending', endedAt: lastLineAt })
    .where(
      and(
        eq(callSessions.status, 'recording'),
        lt(callSessions.startedAt, new Date(now - INTERRUPTED_AFTER_MS)),
      ),
    )
    .returning({ id: callSessions.id })
  const stuck = await db
    .select({ id: callSessions.id })
    .from(callSessions)
    .where(
      and(
        eq(callSessions.status, 'pending'),
        lt(callSessions.endedAt, new Date(now - STUCK_AFTER_MS)),
      ),
    )
  return [...new Set([...interrupted, ...stuck].map((row) => row.id))]
}

// Transcripts are never kept longer than CALL_NOTES_TRANSCRIPT_HOURS, even when notes could
// not be written.
export async function expireOldTranscripts() {
  const cutoff = new Date(Date.now() - env.CALL_NOTES_TRANSCRIPT_HOURS * 60 * MINUTE_MS)
  const sessions = await db
    .update(callSessions)
    .set({ status: 'expired' })
    .where(
      and(
        inArray(callSessions.status, ['recording', 'pending']),
        lt(callSessions.startedAt, cutoff),
      ),
    )
    .returning({ id: callSessions.id })
  const lines = await db
    .delete(callTranscriptLines)
    .where(lt(callTranscriptLines.createdAt, cutoff))
    .returning({ id: callTranscriptLines.id })
  return { sessions: sessions.length, lines: lines.length }
}
