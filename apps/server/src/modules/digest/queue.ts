import { Queue, Worker, type JobsOptions } from 'bullmq'
import type { Server } from 'socket.io'
import { eq } from 'drizzle-orm'
import type { ClientToServerEvents, ServerToClientEvents } from '@xolo/protocol'
import { env } from '../../config/env.js'
import { db } from '../../db/drizzle.js'
import { users } from '../../db/schema/users.js'
import { redis } from '../../redis/client.js'
// Same Redis connection settings the image safety queue uses.
import { mediaRedisConnection } from '../media/safety.js'
import { createDigestForUser, deleteExpiredDigests, hasEnoughNewMessages } from './service.js'

type DigestReason = 'returned' | 'idle'
type DigestJob = { userId: string; reason: DigestReason }
type DigestServer = Server<ClientToServerEvents, ServerToClientEvents>

export const DIGEST_QUEUE = 'notification-digest'
const MINUTE_MS = 60 * 1000
const MAX_IDLE_MS = 30 * 24 * 60 * MINUTE_MS
const RETURN_KEY_TTL_SECONDS = 30 * 24 * 60 * 60
const CLEANUP_INTERVAL_MS = 60 * MINUTE_MS

const digestJobOptions: JobsOptions = {
  attempts: 2,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: 100,
  removeOnFail: 200,
}

let queue: Queue<DigestJob> | null = null
let worker: Worker<DigestJob, void, string> | null = null
let ioRef: DigestServer | null = null
let cleanupTimer: NodeJS.Timeout | null = null

async function enqueueDigest(userId: string, reason: DigestReason) {
  if (!queue) return
  if (!(await hasEnoughNewMessages(userId))) return
  // One job per user at a time. BullMQ job IDs must not contain ':'.
  const jobId = `digest-${userId}`
  const existing = await queue.getJob(jobId)
  if (existing) {
    const state = await existing.getState()
    if (state === 'waiting' || state === 'active' || state === 'delayed' || state === 'prioritized')
      return
    await existing.remove().catch(() => undefined)
  }
  await queue.add('build-digest', { userId, reason }, { jobId })
}

// Trigger 1: called for every new socket. users.last_seen_at is written when the user's last
// socket goes away, so it marks the start of the latest offline period.
export async function onUserConnected(userId: string) {
  if (!queue) return
  const [user] = await db
    .select({ lastSeenAt: users.lastSeenAt, digestEnabled: users.digestEnabled })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!user?.lastSeenAt) return
  // Each offline period is checked once. Extra tabs and page reloads see the same
  // last_seen_at, lose this claim, and do nothing. The claim is taken before the time check,
  // otherwise a reload hours later would measure "away" from an old offline period.
  const claimed = await redis.set(`digest:return:${userId}:${user.lastSeenAt.getTime()}`, '1', {
    condition: 'NX',
    expiration: { type: 'EX', value: RETURN_KEY_TTL_SECONDS },
  })
  if (claimed !== 'OK' || !user.digestEnabled) return
  if (Date.now() - user.lastSeenAt.getTime() < env.DIGEST_AWAY_MINUTES * MINUTE_MS) return
  await enqueueDigest(userId, 'returned')
}

// Trigger 2: a tab that stayed connected but hidden (user away from the screen) is visible again.
// The client reports when it was hidden; the daily limit and message minimum still apply.
export async function onTabResumed(userId: string, hiddenSince: Date) {
  if (!queue) return
  const hiddenMs = Date.now() - hiddenSince.getTime()
  if (hiddenMs < env.DIGEST_AWAY_MINUTES * MINUTE_MS || hiddenMs > MAX_IDLE_MS) return
  await enqueueDigest(userId, 'idle')
}

function runCleanup() {
  void deleteExpiredDigests()
    .then((count) => {
      if (count) console.info('[digest] removed expired digests', { count })
    })
    .catch((error) => console.error('[digest] cleanup failed', error))
}

export function startDigests(io: DigestServer) {
  if (!env.DIGEST_ENABLED) return async () => undefined

  ioRef = io
  queue = new Queue<DigestJob>(DIGEST_QUEUE, {
    connection: mediaRedisConnection(),
    defaultJobOptions: digestJobOptions,
  })
  worker = new Worker<DigestJob, void, string>(
    DIGEST_QUEUE,
    async (job) => {
      const result = await createDigestForUser(job.data.userId)
      if (result.status === 'skipped') {
        console.info('[digest] skipped', { userId: job.data.userId, reason: result.reason })
        return
      }
      ioRef?.to(`user:${job.data.userId}`).emit('digest:ready', result.digest)
      console.info('[digest] created', {
        userId: job.data.userId,
        digestId: result.digest.id,
        source: result.digest.source,
        trigger: job.data.reason,
      })
    },
    {
      connection: mediaRedisConnection(),
      concurrency: 2,
      // Keeps digest traffic inside the AI provider's per-minute quota.
      limiter: { max: env.DIGEST_JOBS_PER_MINUTE, duration: MINUTE_MS },
    },
  )
  worker.on('failed', (job, error) => {
    console.error('[digest] job failed', { userId: job?.data.userId, error: error.message })
  })
  worker.on('error', (error) => console.error('[digest] worker error', error))

  runCleanup()
  cleanupTimer = setInterval(runCleanup, CLEANUP_INTERVAL_MS)
  cleanupTimer.unref()

  return async () => {
    if (cleanupTimer) clearInterval(cleanupTimer)
    cleanupTimer = null
    ioRef = null
    await worker?.close().catch(() => undefined)
    await queue?.close().catch(() => undefined)
    worker = null
    queue = null
  }
}
