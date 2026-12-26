import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm'
import type { Digest, DigestSettings } from '@xolo/protocol'
import { env } from '../../config/env.js'
import { db } from '../../db/drizzle.js'
import { digests } from '../../db/schema/digests.js'
import { users } from '../../db/schema/users.js'
import { collectDigestInput, countNewMessages, writeDigest } from './builder.js'

type DigestRow = typeof digests.$inferSelect
export type DigestResult =
  { status: 'created'; digest: Digest } | { status: 'skipped'; reason: string }

const DAY_MS = 24 * 60 * 60 * 1000

export function toDigestDto(row: DigestRow): Digest {
  return {
    id: row.id,
    headline: row.headline,
    items: row.items,
    messageCount: row.messageCount,
    chatCount: row.chatCount,
    source: row.source,
    periodStart: row.periodStart.toISOString(),
    periodEnd: row.periodEnd.toISOString(),
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
  }
}

// The next digest only covers messages after this point.
async function lastDigestEnd(userId: string) {
  const [last] = await db
    .select({ periodEnd: digests.periodEnd })
    .from(digests)
    .where(eq(digests.userId, userId))
    .orderBy(desc(digests.periodEnd))
    .limit(1)
  return last?.periodEnd ?? null
}

// Cheap check used before queueing a job, so quiet returns never reach the worker.
export async function hasEnoughNewMessages(userId: string) {
  const perChat = await countNewMessages(userId, await lastDigestEnd(userId), new Date())
  return perChat.reduce((sum, chat) => sum + chat.count, 0) >= env.DIGEST_MIN_MESSAGES
}

export async function createDigestForUser(userId: string): Promise<DigestResult> {
  if (!env.DIGEST_ENABLED) return { status: 'skipped', reason: 'digests are disabled' }
  const [user] = await db
    .select({ id: users.id, name: users.name, digestEnabled: users.digestEnabled })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!user) return { status: 'skipped', reason: 'unknown user' }
  if (!user.digestEnabled) return { status: 'skipped', reason: 'turned off by the user' }

  const [today] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(digests)
    .where(and(eq(digests.userId, userId), gt(digests.createdAt, new Date(Date.now() - DAY_MS))))
  if ((today?.count ?? 0) >= env.DIGEST_MAX_PER_DAY)
    return { status: 'skipped', reason: 'daily limit reached' }

  const until = new Date()
  const input = await collectDigestInput(user, await lastDigestEnd(userId), until)
  if (!input || input.messageCount < env.DIGEST_MIN_MESSAGES)
    return { status: 'skipped', reason: 'not enough new messages' }

  const content = await writeDigest(input)
  const row = await db.transaction(async (tx) => {
    // Only the newest digest is shown, so older unread ones are retired.
    await tx
      .update(digests)
      .set({ readAt: until })
      .where(and(eq(digests.userId, userId), isNull(digests.readAt)))
    const [created] = await tx
      .insert(digests)
      .values({
        userId,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        headline: content.headline,
        items: content.items,
        messageCount: input.messageCount,
        chatCount: input.chatCount,
        source: content.source,
        model: content.model,
      })
      .returning()
    return created
  })
  return { status: 'created', digest: toDigestDto(row) }
}

export async function getLatestUnreadDigest(userId: string) {
  const [row] = await db
    .select()
    .from(digests)
    .where(
      and(
        eq(digests.userId, userId),
        isNull(digests.readAt),
        gt(digests.createdAt, new Date(Date.now() - env.DIGEST_RETENTION_DAYS * DAY_MS)),
      ),
    )
    .orderBy(desc(digests.createdAt))
    .limit(1)
  return row ? toDigestDto(row) : null
}

export async function markDigestRead(userId: string, digestId: string) {
  const [row] = await db
    .update(digests)
    .set({ readAt: sql`coalesce(${digests.readAt}, now())` })
    .where(and(eq(digests.id, digestId), eq(digests.userId, userId)))
    .returning({ id: digests.id })
  return Boolean(row)
}

export async function getDigestSettings(userId: string): Promise<DigestSettings> {
  const [user] = await db
    .select({ digestEnabled: users.digestEnabled })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return {
    enabled: user?.digestEnabled ?? false,
    available: env.DIGEST_ENABLED,
    awayMinutes: env.DIGEST_AWAY_MINUTES,
  }
}

export async function updateDigestSettings(userId: string, enabled: boolean) {
  await db.update(users).set({ digestEnabled: enabled }).where(eq(users.id, userId))
  return getDigestSettings(userId)
}

export async function deleteExpiredDigests() {
  const deleted = await db
    .delete(digests)
    .where(lt(digests.createdAt, new Date(Date.now() - env.DIGEST_RETENTION_DAYS * DAY_MS)))
    .returning({ id: digests.id })
  return deleted.length
}
