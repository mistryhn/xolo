import { randomUUID } from 'node:crypto'
import { and, inArray, isNull, lt } from 'drizzle-orm'
import { fileTypeFromBuffer } from 'file-type'
import sharp from 'sharp'
import type { Attachment } from '@xolo/protocol'
import { env } from '../../config/env.js'
import { db } from '../../db/drizzle.js'
import { attachments } from '../../db/schema/chats.js'
import { deleteStoredFile, saveStoredFile } from './storage.js'
import { enqueueAttachmentScan } from './safety.js'

const ALLOWED_IMAGES = {
  'image/jpeg': { ext: 'jpg', format: 'jpeg' },
  'image/png': { ext: 'png', format: 'png' },
  'image/webp': { ext: 'webp', format: 'webp' },
} as const

type AllowedMime = keyof typeof ALLOWED_IMAGES
type AttachmentRow = typeof attachments.$inferSelect

function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode })
}

export function attachmentToDto(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    width: row.width,
    height: row.height,
    url: `/api/media/${row.id}`,
    scanStatus: row.scanStatus,
    scanResult: row.scanResult,
    scannedAt: row.scannedAt?.toISOString() ?? null,
  }
}

async function processImage(buffer: Buffer) {
  const detected = await fileTypeFromBuffer(buffer)
  if (!detected || !(detected.mime in ALLOWED_IMAGES))
    throw httpError(415, 'Only JPEG, PNG, and WebP images are supported')

  const spec = ALLOWED_IMAGES[detected.mime as AllowedMime]
  const maxPixels = env.MAX_IMAGE_DIMENSION * env.MAX_IMAGE_DIMENSION
  let output: { data: Buffer; info: { width: number; height: number } }
  try {
    const pipeline = sharp(buffer, {
      limitInputPixels: maxPixels,
      failOn: 'error',
      animated: false,
    }).rotate()
    const encoded =
      spec.format === 'jpeg'
        ? pipeline.jpeg({ quality: 88 })
        : spec.format === 'png'
          ? pipeline.png()
          : pipeline.webp({ quality: 88 })
    output = await encoded.toBuffer({ resolveWithObject: true })
  } catch {
    throw httpError(400, 'Invalid or unsupported image')
  }

  if (output.info.width > env.MAX_IMAGE_DIMENSION || output.info.height > env.MAX_IMAGE_DIMENSION)
    throw httpError(400, `Image dimensions must be ${env.MAX_IMAGE_DIMENSION}px or smaller`)

  return {
    data: output.data,
    mimeType: detected.mime,
    ext: spec.ext,
    width: output.info.width,
    height: output.info.height,
  }
}

export async function createAttachment(uploaderId: string, buffer: Buffer) {
  if (buffer.length > env.MAX_UPLOAD_BYTES) throw httpError(413, 'Image must be 5 MB or smaller')
  const image = await processImage(buffer)
  const storageKey = `${randomUUID()}.${image.ext}` //attachments/
  await saveStoredFile(storageKey, image.data, image.mimeType)
  try {
    const [row] = await db
      .insert(attachments)
      .values({
        uploaderId,
        storageKey,
        mimeType: image.mimeType,
        sizeBytes: image.data.length,
        width: image.width,
        height: image.height,
        scanStatus: env.MEDIA_SAFETY_ENABLED ? 'pending' : 'safe',
      })
      .returning()
    if (env.MEDIA_SAFETY_ENABLED) {
      await enqueueAttachmentScan(row.id).catch((error) =>
        console.error('[media] failed to enqueue scan', { attachmentId: row.id, error }),
      )
    }
    return row
  } catch (error) {
    await deleteStoredFile(storageKey).catch(() => undefined)
    throw error
  }
}

export async function getAttachmentsForMessages(messageIds: string[]) {
  const result = new Map<string, Attachment[]>()
  if (!messageIds.length) return result
  const rows = await db
    .select()
    .from(attachments)
    .where(inArray(attachments.messageId, messageIds))
    .orderBy(attachments.position)
  for (const row of rows) {
    if (!row.messageId) continue
    const list = result.get(row.messageId) ?? []
    list.push(attachmentToDto(row))
    result.set(row.messageId, list)
  }
  return result
}

export async function cleanupOrphanAttachments() {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const stale = await db
    .delete(attachments)
    .where(and(isNull(attachments.messageId), lt(attachments.createdAt, cutoff)))
    .returning({ storageKey: attachments.storageKey })
  for (const row of stale) {
    await deleteStoredFile(row.storageKey).catch((error) =>
      console.error('[media] failed to delete orphan file', { storageKey: row.storageKey, error }),
    )
  }
  return stale.length
}

export function startAttachmentCleanup() {
  const run = () => {
    void cleanupOrphanAttachments().catch((error) =>
      console.error('[media] orphan cleanup failed', error),
    )
  }
  run()
  const timer = setInterval(run, 60 * 60 * 1000)
  timer.unref()
  return timer
}
