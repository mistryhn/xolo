import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { composeSchema, rewriteSchema, translateSchema } from '@xolo/protocol'
import { env } from '../../config/env.js'
import { ai } from './index.js'
import { composeMessage, rewriteMessage, translateMessage } from './service.js'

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

  app.post('/rewrite', { onRequest: [app.authenticate] }, async (request) => {
    const { text, tone } = rewriteSchema.parse(request.body)
    return { data: { text: await rewriteMessage(text, tone) } }
  })

  app.post('/translate', { onRequest: [app.authenticate] }, async (request) => {
    const { text, targetLanguage } = translateSchema.parse(request.body)
    return { data: { text: await translateMessage(text, targetLanguage) } }
  })

  app.post('/compose', { onRequest: [app.authenticate] }, async (request) => {
    const { notes, tone } = composeSchema.parse(request.body)
    return { data: { text: await composeMessage(notes, tone) } }
  })
}
