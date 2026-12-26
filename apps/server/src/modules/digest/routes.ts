import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { digestSettingsInputSchema } from '@xolo/protocol'
import {
  getDigestSettings,
  getLatestUnreadDigest,
  markDigestRead,
  updateDigestSettings,
} from './service.js'

const digestParamsSchema = z.object({ digestId: z.string().uuid() })

function badRequest(message: string) {
  return { error: { code: 'BAD_REQUEST', message } }
}

export async function digestRoutes(app: FastifyInstance) {
  // The newest digest the user has not dismissed yet, or null.
  app.get('/latest', { onRequest: [app.authenticate] }, async (request) => ({
    data: await getLatestUnreadDigest(request.user.sub),
  }))

  app.post('/:digestId/read', { onRequest: [app.authenticate] }, async (request, reply) => {
    const params = digestParamsSchema.safeParse(request.params)
    if (!params.success) return reply.status(400).send(badRequest('Invalid digest id'))
    if (!(await markDigestRead(request.user.sub, params.data.digestId)))
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Digest not found' } })
    // Other open tabs hide the panel too.
    app.io.to(`user:${request.user.sub}`).emit('digest:read', { digestId: params.data.digestId })
    return { data: { ok: true } }
  })

  app.get('/settings', { onRequest: [app.authenticate] }, async (request) => ({
    data: await getDigestSettings(request.user.sub),
  }))

  app.put('/settings', { onRequest: [app.authenticate] }, async (request, reply) => {
    const input = digestSettingsInputSchema.safeParse(request.body)
    if (!input.success) return reply.status(400).send(badRequest('enabled must be true or false'))
    return { data: await updateDigestSettings(request.user.sub, input.data.enabled) }
  })
}
