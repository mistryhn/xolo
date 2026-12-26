import { index, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core'
import { chats, messages } from './chats.js'
import { users } from './users.js'

// recording: notes are on (or were on) and the call is still going.
// pending: the call ended and the notes job is queued.
// done / skipped / expired: finished; the transcript lines are deleted.
export type CallSessionStatus = 'recording' | 'pending' | 'done' | 'skipped' | 'expired'

// One call that had notes turned on at least once.
export const callSessions = pgTable(
  'call_sessions',
  {
    // The in-memory call id, so a call has at most one notes session.
    id: uuid('id').primaryKey(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id),
    startedBy: uuid('started_by')
      .notNull()
      .references(() => users.id),
    // Notes are written in the subtitle language of the person who turned them on.
    language: varchar('language', { length: 40 }).notNull(),
    status: varchar('status', { length: 12 })
      .$type<CallSessionStatus>()
      .notNull()
      .default('recording'),
    notesMessageId: uuid('notes_message_id').references(() => messages.id),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [index('call_sessions_status_started_idx').on(t.status, t.startedAt)],
)

// Subtitle lines saved while notes were on. Deleted as soon as the notes are written.
export const callTranscriptLines = pgTable(
  'call_transcript_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => callSessions.id, { onDelete: 'cascade' }),
    speakerId: uuid('speaker_id')
      .notNull()
      .references(() => users.id),
    // What was said, in the language it was spoken.
    text: text('text').notNull(),
    language: varchar('language', { length: 40 }).notNull(),
    // When the phrase ended; lines can finish transcribing out of order.
    spokenAt: timestamp('spoken_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('call_transcript_lines_session_idx').on(t.sessionId, t.spokenAt),
    index('call_transcript_lines_created_idx').on(t.createdAt),
  ],
)
