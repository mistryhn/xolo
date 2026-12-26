import { Queue, Worker, type JobsOptions } from 'bullmq'
import type { Server } from 'socket.io'
import type { ClientToServerEvents, ServerToClientEvents } from '@xolo/protocol'
import { env } from '../../config/env.js'
// Same Redis connection settings the image safety queue uses.
import { mediaRedisConnection } from '../media/safety.js'
import { queueMessageEmbedding } from '../search/embedding.js'
import { createCallNotes, expireOldTranscripts, findSessionsToRecover } from './service.js'

type CallNotesJob = { sessionId: string }
type NotesServer = Server<ClientToServerEvents, ServerToClientEvents>

export const CALL_NOTES_QUEUE = 'call-notes'
const MINUTE_MS = 60 * 1000
const MAINTENANCE_INTERVAL_MS = 60 * MINUTE_MS

// AI failures are retried; the last attempt posts fallback notes instead of failing.
const callNotesJobOptions: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: 100,
  removeOnFail: 200,
}

let queue: Queue<CallNotesJob> | null = null
let worker: Worker<CallNotesJob, void, string> | null = null
let ioRef: NotesServer | null = null
let maintenanceTimer: NodeJS.Timeout | null = null

export async function enqueueCallNotes(sessionId: string) {
  if (!queue) return
  // One job per call. BullMQ job IDs must not contain ':'.
  const jobId = `call-notes-${sessionId}`
  const existing = await queue.getJob(jobId)
  if (existing) {
    const state = await existing.getState()
    if (state === 'waiting' || state === 'active' || state === 'delayed' || state === 'prioritized')
      return
    await existing.remove().catch(() => undefined)
  }
  await queue.add('write-call-notes', { sessionId }, { jobId })
}

async function runMaintenance() {
  // Expire first, so sessions too old to keep are not queued again.
  const expired = await expireOldTranscripts()
  if (expired.sessions || expired.lines) console.info('[call-notes] expired transcripts', expired)
  if (!queue) return
  const recover = await findSessionsToRecover()
  for (const sessionId of recover) await enqueueCallNotes(sessionId)
  if (recover.length) console.info('[call-notes] queued again', { sessions: recover.length })
}

// When notes are turned off, only the cleanup runs, so transcripts saved before still expire.
export function startCallNotes(io: NotesServer) {
  if (env.CALL_NOTES_ENABLED) startWorker(io)

  const maintain = () =>
    void runMaintenance().catch((error) => console.error('[call-notes] maintenance failed', error))
  maintain()
  maintenanceTimer = setInterval(maintain, MAINTENANCE_INTERVAL_MS)
  maintenanceTimer.unref()

  return async () => {
    if (maintenanceTimer) clearInterval(maintenanceTimer)
    maintenanceTimer = null
    ioRef = null
    await worker?.close().catch(() => undefined)
    await queue?.close().catch(() => undefined)
    worker = null
    queue = null
  }
}

function startWorker(io: NotesServer) {
  ioRef = io
  queue = new Queue<CallNotesJob>(CALL_NOTES_QUEUE, {
    connection: mediaRedisConnection(),
    defaultJobOptions: callNotesJobOptions,
  })
  worker = new Worker<CallNotesJob, void, string>(
    CALL_NOTES_QUEUE,
    async (job) => {
      // attemptsMade counts finished attempts, so it is 0 while the first one runs.
      const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
      const result = await createCallNotes(job.data.sessionId, { allowFallback: lastAttempt })
      if (result.status === 'skipped') {
        console.info('[call-notes] skipped', {
          sessionId: job.data.sessionId,
          reason: result.reason,
        })
        return
      }
      const { message, memberIds } = result
      ioRef
        ?.to(`chat:${message.chatId}`)
        .to(memberIds.map((userId) => `user:${userId}`))
        .emit('chat:message', message)
      queueMessageEmbedding(message.id, message.body)
      console.info('[call-notes] posted', {
        sessionId: job.data.sessionId,
        messageId: message.id,
        source: message.callNotes?.source,
        lines: message.callNotes?.lineCount,
      })
    },
    {
      connection: mediaRedisConnection(),
      concurrency: 2,
      // Keeps notes traffic inside the AI provider's per-minute quota.
      limiter: { max: env.CALL_NOTES_JOBS_PER_MINUTE, duration: MINUTE_MS },
    },
  )
  worker.on('failed', (job, error) => {
    console.error('[call-notes] job failed', {
      sessionId: job?.data.sessionId,
      attempt: job?.attemptsMade,
      error: error.message,
    })
  })
  worker.on('error', (error) => console.error('[call-notes] worker error', error))
}
