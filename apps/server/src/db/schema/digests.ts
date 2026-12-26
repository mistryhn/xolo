import { index, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core'
import type { DigestItem, DigestSource } from '@xolo/protocol'
import { users } from './users.js'

// One "While you were away" summary for one user.
export const digests = pgTable(
  'digests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    // Oldest and newest moment the digest covers. The next digest starts after periodEnd,
    // so the same messages are never summarized twice.
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
    headline: text('headline').notNull(),
    items: jsonb('items').$type<DigestItem[]>().notNull(),
    messageCount: integer('message_count').notNull(),
    chatCount: integer('chat_count').notNull(),
    source: varchar('source', { length: 10 }).$type<DigestSource>().notNull(),
    model: varchar('model', { length: 80 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    // Set when the user dismisses the digest.
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (t) => [index('digests_user_created_idx').on(t.userId, t.createdAt)],
)
