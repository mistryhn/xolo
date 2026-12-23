import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { attachmentIdSchema } from '@xolo/protocol'
import { db } from '../../db/drizzle.js'
import { attachments, messages } from '../../db/schema/chats.js'
import { participant } from '../chat/service.js'
import { createAttachment, attachmentToDto } from './service.js'
import { ensureStorageReady, readStoredFile } from './storage.js'

const UPLOAD_LIMIT = 20
const UPLOAD_WINDOW_MS = 60_000
const uploadTimes = new Map<string, number[]>()

function allowUpload(userId: string) {
  const now = Date.now()
  const recent = (uploadTimes.get(userId) ?? []).filter((time) => now - time < UPLOAD_WINDOW_MS)
  if (recent.length >= UPLOAD_LIMIT) {
    uploadTimes.set(userId, recent)
    return false
  }
  recent.push(now)
  uploadTimes.set(userId, recent)
  return true
}

function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode })
}

export async function mediaRoutes(app: FastifyInstance) {
  await ensureStorageReady()

  app.post('/uploads', { onRequest: [app.authenticate] }, async (request, reply) => {
    if (!allowUpload(request.user.sub))
      throw httpError(429, 'Too many image uploads. Please try again shortly.')
    const file = await request.file()
    if (!file) throw httpError(400, 'Image file is required')
    if (file.fieldname !== 'file') throw httpError(400, 'Image must be sent in the file field')
    const buffer = await file.toBuffer()
    const attachment = await createAttachment(request.user.sub, buffer)
    return reply.status(201).send({ data: attachmentToDto(attachment) })
  })

  app.get('/media/:attachmentId', { onRequest: [app.authenticate] }, async (request, reply) => {
    const parsedId = attachmentIdSchema.safeParse(
      (request.params as { attachmentId: string }).attachmentId,
    )
    if (!parsedId.success)
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Image not found' } })
    const [attachment] = await db
      .select()
      .from(attachments)
      .where(eq(attachments.id, parsedId.data))
      .limit(1)
    if (!attachment)
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Image not found' } })

    if (attachment.messageId) {
      const [message] = await db
        .select({ chatId: messages.chatId })
        .from(messages)
        .where(eq(messages.id, attachment.messageId))
        .limit(1)
      if (!message || !(await participant(message.chatId, request.user.sub)))
        return reply
          .status(403)
          .send({ error: { code: 'FORBIDDEN', message: 'You cannot view this image' } })
    } else if (attachment.uploaderId !== request.user.sub) {
      return reply
        .status(403)
        .send({ error: { code: 'FORBIDDEN', message: 'You cannot view this image' } })
    }

    if (attachment.scanStatus === 'pending' || attachment.scanStatus === 'scanning')
      return reply
        .status(409)
        .send({ error: { code: 'MEDIA_PENDING', message: 'Image is still being checked' } })
    if (attachment.scanStatus === 'flagged')
      return reply
        .status(403)
        .send({ error: { code: 'MEDIA_FLAGGED', message: 'Image was flagged by safety checks' } })
    if (attachment.scanStatus === 'failed')
      return reply
        .status(403)
        .send({ error: { code: 'MEDIA_FAILED', message: 'Image could not be verified' } })

    const data = await readStoredFile(attachment.storageKey)
    if (!data)
      return reply
        .status(404)
        .send({ error: { code: 'NOT_FOUND', message: 'Image file not found' } })

    const extension =
      attachment.mimeType === 'image/png'
        ? 'png'
        : attachment.mimeType === 'image/webp'
          ? 'webp'
          : 'jpg'
    return reply
      .header('Content-Type', attachment.mimeType)
      .header('Content-Length', String(data.length))
      .header('Cache-Control', 'private, max-age=300')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `inline; filename="image-${attachment.id}.${extension}"`)
      .send(data)
  })
}
