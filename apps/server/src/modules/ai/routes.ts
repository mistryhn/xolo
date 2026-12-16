import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { ai } from './index.js'

const pingSchema = z.object({
  prompt: z.string().trim().min(1).max(500).default('Reply with the single word: pong'),
})

export async function aiRoutes(app: FastifyInstance) {
  app.post('/ping', { onRequest: [app.authenticate] }, async (request) => {
    const { prompt } = pingSchema.parse(request.body ?? {})
    const text = await ai.generateText({
      system: 'You are a concise assistant. Follow the user instruction exactly.',
      prompt,
      maxOutputTokens: 64,
    })
    return { data: { text, model: env.AI_MODEL } }
  })
}
