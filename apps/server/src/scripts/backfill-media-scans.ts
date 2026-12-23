import { Queue } from 'bullmq'
import { eq, inArray } from 'drizzle-orm'
import { env } from '../config/env.js'
import { db, pool } from '../db/drizzle.js'
import { attachments } from '../db/schema/chats.js'
import {
  MEDIA_SAFETY_QUEUE,
  mediaRedisConnection,
  mediaScanJobOptions,
} from '../modules/media/safety.js'

if (!env.MEDIA_SAFETY_ENABLED) {
  console.log('[media] media safety is disabled; nothing to backfill')
  await pool.end()
} else {
  const queue = new Queue<{ attachmentId: string }>(MEDIA_SAFETY_QUEUE, {
    connection: mediaRedisConnection(),
    defaultJobOptions: mediaScanJobOptions,
  })
  try {
    await db
      .update(attachments)
      .set({ scanStatus: 'pending' })
      .where(eq(attachments.scanStatus, 'scanning'))
    const rows = await db
      .select({ id: attachments.id })
      .from(attachments)
      .where(inArray(attachments.scanStatus, ['pending', 'failed']))

    let enqueued = 0
    for (const row of rows) {
      const existing = await queue.getJob(row.id)
      if (existing) {
        const state = await existing.getState()
        if (
          state === 'waiting' ||
          state === 'active' ||
          state === 'delayed' ||
          state === 'prioritized'
        )
          continue
        await existing.remove().catch(() => undefined)
      }
      await queue.add('scan-image', { attachmentId: row.id }, { jobId: row.id })
      enqueued++
    }
    console.log(`[media] enqueued ${enqueued} attachment scans`)
  } finally {
    await queue.close()
    await pool.end()
  }
}
