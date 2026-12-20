import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { cosineDistance } from 'drizzle-orm/sql/functions/vector'
import type { SearchInput, SearchResult } from '@xolo/protocol'
import { env } from '../../config/env.js'
import { db } from '../../db/drizzle.js'
import { chatParticipants, messages } from '../../db/schema/chats.js'
import { ai } from '../ai/index.js'

const minimumSimilarity = 0.55
const maximumDistance = 1 - minimumSimilarity

function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode })
}

async function assertParticipant(chatId: string, userId: string) {
  const [membership] = await db
    .select({ id: chatParticipants.id })
    .from(chatParticipants)
    .where(
      and(
        eq(chatParticipants.chatId, chatId),
        eq(chatParticipants.userId, userId),
        isNull(chatParticipants.leftAt),
      ),
    )
    .limit(1)
  if (!membership) throw httpError(403, 'You are not a participant in this chat')
}

export async function searchChat(
  chatId: string,
  userId: string,
  input: SearchInput,
): Promise<SearchResult[]> {
  await assertParticipant(chatId, userId)

  const [queryEmbedding] = await ai.embed([input.query])

  if (!queryEmbedding || queryEmbedding.length !== env.AI_EMBEDDING_DIMENSIONS)
    throw httpError(502, 'Embedding model returned an unexpected vector size')

  const distance = cosineDistance(messages.embedding, queryEmbedding)
  const rows = await db
    .select({
      id: messages.id,
      body: messages.body,
      alias: chatParticipants.alias,
      senderId: messages.senderId,
      createdAt: messages.createdAt,
      moderation: messages.moderation,
      distance: sql<number>`${distance}`.mapWith(Number),
    })
    .from(messages)
    .innerJoin(
      chatParticipants,
      and(
        eq(chatParticipants.chatId, messages.chatId),
        eq(chatParticipants.userId, messages.senderId),
      ),
    )
    .where(
      and(
        eq(messages.chatId, chatId),
        isNotNull(messages.embedding),
        sql`${distance} <= ${maximumDistance}`,
      ),
    )
    .orderBy(distance)
    .limit(input.limit)

  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    alias: row.alias,
    senderId: row.senderId,
    createdAt: row.createdAt.toISOString(),
    similarity: Math.max(0, Math.min(1, 1 - row.distance)),
    moderation: row.moderation ?? null,
  }))
}
