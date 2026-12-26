import {
  pgTable,
  timestamp,
  uuid,
  varchar,
  integer,
  text,
  jsonb,
  vector,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type {
  CallNotes,
  MediaModerationResult,
  MediaScanStatus,
  MessageKind,
  ModerationResult,
} from '@xolo/protocol'
import { users } from './users.js'

export const chats = pgTable('chats', {
  id: uuid('id').defaultRandom().primaryKey(),
  type: varchar('type', { length: 10 }).notNull(),
  status: varchar('status', { length: 10 }).notNull().default('open'),
  title: varchar('title', { length: 80 }),
  zoneKey: varchar('zone_key', { length: 12 }).notNull(),
  memberCap: integer('member_cap').notNull().default(2),
  creatorId: uuid('creator_id')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
})

export const chatParticipants = pgTable(
  'chat_participants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    alias: varchar('alias', { length: 32 }).notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
    leftAt: timestamp('left_at', { withTimezone: true }),
    // Everything from other people after this time is unread. Existing rows get the
    // migration time, so old history starts as read instead of showing huge badges.
    lastReadAt: timestamp('last_read_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('participant_once').on(t.chatId, t.userId)],
)

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id),
    clientId: uuid('client_id').notNull(),
    body: text('body').notNull(),
    // "call_notes" messages keep a plain-text version in body for search, previews and AI.
    kind: varchar('kind', { length: 20 }).$type<MessageKind>().notNull().default('text'),
    callNotes: jsonb('call_notes').$type<CallNotes | null>(),
    moderation: jsonb('moderation').$type<ModerationResult | null>(),
    embedding: vector('embedding', { dimensions: 1536 }),
    embeddingModel: varchar('embedding_model', { length: 80 }),
    embeddedAt: timestamp('embedded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('message_client_id').on(t.senderId, t.clientId),
    // Unread counts and digests read "messages in this chat after time X".
    index('messages_chat_created_idx').on(t.chatId, t.createdAt),
    index('messages_embedding_hnsw_idx') //Hierarchical Navigable Small World.
      .using('hnsw', t.embedding.op('vector_cosine_ops'))
      .with({ m: 16, ef_construction: 64 }),
  ],
)

export const reactions = pgTable(
  'reactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    emoji: varchar('emoji', { length: 16 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('reaction_once').on(t.messageId, t.userId, t.emoji)],
)

export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uploaderId: uuid('uploader_id')
      .notNull()
      .references(() => users.id),
    messageId: uuid('message_id').references(() => messages.id),
    position: integer('position').notNull().default(0),
    storageKey: varchar('storage_key', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 64 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    scanStatus: varchar('scan_status', { length: 10 })
      .$type<MediaScanStatus>()
      .notNull()
      .default('pending'),
    scanResult: jsonb('scan_result').$type<MediaModerationResult | null>(),
    scannedAt: timestamp('scanned_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('attachments_message_id_idx').on(t.messageId),
    uniqueIndex('attachments_storage_key_idx').on(t.storageKey),
  ],
)
