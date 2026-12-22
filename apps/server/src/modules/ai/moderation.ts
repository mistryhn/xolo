import type { Server } from 'socket.io'
import type { ClientToServerEvents, ServerToClientEvents } from '@xolo/protocol'
import { moderateMessage } from './service.js'

export function queueModeration(
  io: Server<ClientToServerEvents, ServerToClientEvents>,
  chatId: string,
  userId: string,
  message: { id: string; body: string },
) {
  if (!message.body.trim()) return
  void moderateMessage(message.id, message.body)
    .then((moderation) => {
      io.to(`chat:${chatId}`).to(`user:${userId}`).emit('chat:moderation', {
        messageId: message.id,
        chatId,
        moderation,
      })
    })
    .catch((error) => {
      console.error('[moderation] failed', { messageId: message.id, error })
    })
}
