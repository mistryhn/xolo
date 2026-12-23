import { Queue, Worker, type JobsOptions } from 'bullmq'
import type { Server } from 'socket.io'
import { eq } from 'drizzle-orm'
import {
  mediaModerationResultSchema,
  type ClientToServerEvents,
  type MediaModerationResult,
  type ServerToClientEvents,
} from '@xolo/protocol'
import { env } from '../../config/env.js'
import { db } from '../../db/drizzle.js'
import { attachments, messages } from '../../db/schema/chats.js'
import { ai } from '../ai/index.js'
import { readStoredFile } from './storage.js'

type MediaScanJob = { attachmentId: string }
type AttachmentRow = typeof attachments.$inferSelect
type MediaServer = Server<ClientToServerEvents, ServerToClientEvents>

let queue: Queue<MediaScanJob> | null = null
let worker: Worker<MediaScanJob, void, string> | null = null
let ioRef: MediaServer | null = null
let recoveryTimer: NodeJS.Timeout | null = null

export const MEDIA_SAFETY_QUEUE = 'media-safety'

export const mediaScanJobOptions: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 3000 },
  removeOnComplete: 100,
  removeOnFail: 500,
}

export function mediaRedisConnection() {
  const url = new URL(env.REDIS_URL)
  const dbIndex = url.pathname && url.pathname !== '/' ? Number(url.pathname.slice(1)) : undefined
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(Number.isInteger(dbIndex) ? { db: dbIndex } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  }
}

function parseJson(text: string): unknown {
  const trimmed = text.trim()
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    return JSON.parse(unfenced)
  } catch {
    const start = unfenced.indexOf('{')
    const end = unfenced.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(unfenced.slice(start, end + 1))
    throw new Error('AI returned an invalid response')
  }
}

function isFlaggedMedia(result: MediaModerationResult) {
  return (
    result.nsfw ||
    result.violence ||
    result.hate ||
    result.selfHarm ||
    result.illegal ||
    result.severity === 'medium' ||
    result.severity === 'high'
  )
}

async function emitAttachmentStatus(row: AttachmentRow) {
  if (!ioRef) return
  const rooms = [`user:${row.uploaderId}`]
  if (row.messageId) {
    const [message] = await db
      .select({ chatId: messages.chatId })
      .from(messages)
      .where(eq(messages.id, row.messageId))
      .limit(1)
    if (message) rooms.push(`chat:${message.chatId}`)
  }
  ioRef.to(rooms).emit('attachment:status', {
    attachmentId: row.id,
    scanStatus: row.scanStatus,
    scanResult: row.scanResult,
    scannedAt: row.scannedAt?.toISOString() ?? null,
  })
}

async function processAttachment(attachmentId: string) {
  const [attachment] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, attachmentId))
    .limit(1)
  if (!attachment) return
  if (attachment.scanStatus === 'safe' || attachment.scanStatus === 'flagged') return

  await db
    .update(attachments)
    .set({ scanStatus: 'scanning' })
    .where(eq(attachments.id, attachmentId))

  const data = await readStoredFile(attachment.storageKey)
  if (!data) throw new Error('Attachment file not found')

  const response = await ai.moderateImage({ mimeType: attachment.mimeType, data })
  const parsed = mediaModerationResultSchema.safeParse(parseJson(response))
  if (!parsed.success) throw new Error('AI returned an invalid moderation response')

  const scanStatus = isFlaggedMedia(parsed.data) ? 'flagged' : 'safe'
  const [updated] = await db
    .update(attachments)
    .set({ scanStatus, scanResult: parsed.data, scannedAt: new Date() })
    .where(eq(attachments.id, attachmentId))
    .returning()
  if (updated) await emitAttachmentStatus(updated)
}

export async function enqueueAttachmentScan(attachmentId: string) {
  if (!queue) return
  const existing = await queue.getJob(attachmentId)
  if (existing) {
    const state = await existing.getState()
    if (state === 'waiting' || state === 'active' || state === 'delayed' || state === 'prioritized')
      return
    await existing.remove().catch(() => undefined)
  }
  await queue.add('scan-image', { attachmentId }, { jobId: attachmentId })
}

async function recoverPendingScans(resetScanning: boolean) {
  if (resetScanning) {
    await db
      .update(attachments)
      .set({ scanStatus: 'pending' })
      .where(eq(attachments.scanStatus, 'scanning'))
  }
  const pending = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(eq(attachments.scanStatus, 'pending'))
  for (const attachment of pending) await enqueueAttachmentScan(attachment.id)
}

export function startMediaSafety(io: MediaServer) {
  if (!env.MEDIA_SAFETY_ENABLED) return async () => undefined

  ioRef = io
  queue = new Queue<MediaScanJob>(MEDIA_SAFETY_QUEUE, {
    connection: mediaRedisConnection(),
    defaultJobOptions: mediaScanJobOptions,
  })
  worker = new Worker<MediaScanJob, void, string>(
    MEDIA_SAFETY_QUEUE,
    async (job) => {
      await processAttachment(job.data.attachmentId)
    },
    {
      connection: mediaRedisConnection(),
      concurrency: env.MEDIA_SCAN_CONCURRENCY,
    },
  )
  worker.on('failed', (job, error) => {
    if (!job) return
    const attempts = job.opts.attempts ?? 1
    if (job.attemptsMade < attempts) return
    void (async () => {
      const [updated] = await db
        .update(attachments)
        .set({ scanStatus: 'failed', scanResult: null, scannedAt: new Date() })
        .where(eq(attachments.id, job.data.attachmentId))
        .returning()
      if (updated) await emitAttachmentStatus(updated)
      console.error('[media] image scan failed', {
        attachmentId: job.data.attachmentId,
        error: error.message,
      })
    })().catch((failure) =>
      console.error('[media] failed to persist scan failure', {
        attachmentId: job.data.attachmentId,
        error: failure,
      }),
    )
  })
  worker.on('error', (error) => {
    console.error('[media] scan worker error', error)
  })

  void recoverPendingScans(true).catch((error) =>
    console.error('[media] failed to recover pending scans', error),
  )
  recoveryTimer = setInterval(
    () => {
      void recoverPendingScans(false).catch((error) =>
        console.error('[media] failed to recover pending scans', error),
      )
    },
    10 * 60 * 1000,
  )
  recoveryTimer.unref()

  return async () => {
    if (recoveryTimer) clearInterval(recoveryTimer)
    recoveryTimer = null
    ioRef = null
    await worker?.close().catch(() => undefined)
    await queue?.close().catch(() => undefined)
    worker = null
    queue = null
  }
}
