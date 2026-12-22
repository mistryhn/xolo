import { eq } from 'drizzle-orm'
import { env } from '../../config/env.js'
import { db } from '../../db/drizzle.js'
import { messages } from '../../db/schema/chats.js'
import { ai } from '../ai/index.js'

export async function embedMessage(messageId: string, body: string) {
  const [embedding] = await ai.embed([body])
  if (!embedding || embedding.length !== env.AI_EMBEDDING_DIMENSIONS)
    throw new Error('Embedding model returned an unexpected vector size')
  await db
    .update(messages)
    .set({
      embedding,
      embeddingModel: env.AI_EMBEDDING_MODEL,
      embeddedAt: new Date(),
    })
    .where(eq(messages.id, messageId))
}

export function queueMessageEmbedding(messageId: string, body: string) {
  if (!body.trim()) return
  void embedMessage(messageId, body).catch((error) => {
    console.error('[embeddings] failed', { messageId, error })
  })
}
