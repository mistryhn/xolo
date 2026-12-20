import { eq, isNull } from 'drizzle-orm'
import { env } from '../config/env.js'
import { db, pool } from '../db/drizzle.js'
import { messages } from '../db/schema/chats.js'
import { ai } from '../modules/ai/index.js'

const batchSize = 20
let total = 0

try {
  while (true) {
    const pending = await db
      .select({ id: messages.id, body: messages.body })
      .from(messages)
      .where(isNull(messages.embedding))
      .limit(batchSize)
    if (!pending.length) break

    const vectors = await ai.embed(pending.map((message) => message.body))
    if (vectors.length !== pending.length)
      throw new Error('Embedding model returned the wrong number of vectors')

    for (let index = 0; index < pending.length; index++) {
      const vector = vectors[index]
      if (!vector || vector.length !== env.AI_EMBEDDING_DIMENSIONS)
        throw new Error('Embedding model returned an unexpected vector size')
      await db
        .update(messages)
        .set({
          embedding: vector,
          embeddingModel: env.AI_EMBEDDING_MODEL,
          embeddedAt: new Date(),
        })
        .where(eq(messages.id, pending[index].id))
    }

    total += pending.length
    console.log(`[embeddings] embedded ${total} messages`)
    if (pending.length === batchSize) await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  console.log(`[embeddings] done, embedded ${total} messages`)
} finally {
  await pool.end()
}
