import { and, eq, gt, inArray, isNull, ne, sql } from 'drizzle-orm'
import { db } from '../../db/drizzle.js'
import { chatParticipants, messages } from '../../db/schema/chats.js'

// Unread = messages from other people that arrived after the reader's last_read_at.
export async function getUnreadCounts(userId: string, chatIds: string[]) {
  if (!chatIds.length) return new Map<string, number>()
  const rows = await db
    .select({
      chatId: chatParticipants.chatId,
      unreadCount: sql<number>`count(${messages.id})::int`,
    })
    .from(chatParticipants)
    .leftJoin(
      messages,
      and(
        eq(messages.chatId, chatParticipants.chatId),
        ne(messages.senderId, userId),
        gt(messages.createdAt, chatParticipants.lastReadAt),
      ),
    )
    .where(
      and(
        eq(chatParticipants.userId, userId),
        isNull(chatParticipants.leftAt),
        inArray(chatParticipants.chatId, chatIds),
      ),
    )
    .groupBy(chatParticipants.chatId)
  return new Map(rows.map((row) => [row.chatId, row.unreadCount]))
}

// Marks everything up to `messageId` as read for this user.
export async function markChatRead(chatId: string, userId: string, messageId: string) {
  const [message] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.chatId, chatId)))
    .limit(1)
  if (!message) throw new Error('Message not found')

  // The message time is read inside SQL because Postgres keeps microseconds and a JS Date
  // does not; copying it through JS would leave the message itself counted as unread.
  // greatest() stops a slow tab from moving the read point backwards.
  const readUpTo = sql`(select ${messages.createdAt} from ${messages} where ${messages.id} = ${messageId})`
  const [row] = await db
    .update(chatParticipants)
    .set({ lastReadAt: sql`greatest(${chatParticipants.lastReadAt}, ${readUpTo})` })
    .where(
      and(
        eq(chatParticipants.chatId, chatId),
        eq(chatParticipants.userId, userId),
        isNull(chatParticipants.leftAt),
      ),
    )
    .returning({ lastReadAt: chatParticipants.lastReadAt })
  if (!row) throw new Error('You are not in this chat')

  const unreadCount = (await getUnreadCounts(userId, [chatId])).get(chatId) ?? 0
  return { chatId, unreadCount, lastReadAt: row.lastReadAt.toISOString() }
}
