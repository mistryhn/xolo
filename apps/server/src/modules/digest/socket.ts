import type { Socket } from 'socket.io'
import {
  digestResumeSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@xolo/protocol'
import { onTabResumed } from './queue.js'

type XoloSocket = Socket<ClientToServerEvents, ServerToClientEvents> & { data: { userId: string } }

export function registerDigestSocket(socket: XoloSocket) {
  socket.on('digest:resume', (data) => {
    const parsed = digestResumeSchema.safeParse(data)
    if (!parsed.success) return
    void onTabResumed(socket.data.userId, new Date(parsed.data.hiddenSince)).catch((error) =>
      console.error('[digest] resume check failed', error),
    )
  })
}
