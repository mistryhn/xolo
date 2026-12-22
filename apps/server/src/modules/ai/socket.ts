import type { Socket } from 'socket.io'
import {
  assistantAskSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@xolo/protocol'
import { participant } from '../chat/service.js'
import { prepareAssistantAnswer } from './assistant.js'

type XoloSocket = Socket<ClientToServerEvents, ServerToClientEvents> & {
  data: { userId: string }
}

type ActiveRequest = { socketId: string; controller: AbortController }

const RATE_LIMIT = 10
const RATE_WINDOW_MS = 60_000
const activeRequests = new Map<string, ActiveRequest>()
const rateLimits = new Map<string, number[]>()

function allowRequest(userId: string) {
  const now = Date.now()
  console.log('now', now)

  const recent = (rateLimits.get(userId) ?? []).filter((time) => now - time < RATE_WINDOW_MS)
  console.log('recent', recent)

  if (recent.length >= RATE_LIMIT) {
    rateLimits.set(userId, recent)
    return false
  }
  recent.push(now)
  rateLimits.set(userId, recent)
  console.log('rateLimits', rateLimits)
  console.log('recent', recent)
  return true
}

function abortSocketRequests(socketId: string) {
  for (const [requestId, active] of activeRequests) {
    if (active.socketId !== socketId) continue
    active.controller.abort()
    activeRequests.delete(requestId)
  }
}

export function registerAssistantSocket(socket: XoloSocket) {
  socket.on('ai:ask', async (data, ack) => {
    let ackSent = false

    try {
      const parsed = assistantAskSchema.safeParse(data)
      if (!parsed.success) throw new Error('Question must be between 2 and 500 characters')
      const input = parsed.data
      if (activeRequests.has(input.requestId)) throw new Error('This AI request is already running')
      if (!allowRequest(socket.data.userId))
        throw new Error('Too many AI requests. Please try again shortly.')

      const member = await participant(input.chatId, socket.data.userId)
      if (!member) throw new Error('You are not a participant in this chat')

      const controller = new AbortController()
      activeRequests.set(input.requestId, { socketId: socket.id, controller })
      ack({ ok: true })
      ackSent = true

      void (async () => {
        try {
          const { sources, stream } = await prepareAssistantAnswer(
            input.chatId,
            socket.data.userId,
            input.question,
            controller.signal,
          )
          if (controller.signal.aborted) return

          socket.emit('ai:start', {
            requestId: input.requestId,
            chatId: input.chatId,
            sources,
          })

          let answer = ''

          for await (const chunk of stream) {
            if (controller.signal.aborted) break

            answer += chunk
            socket.emit('ai:chunk', { requestId: input.requestId, text: chunk })
          }

          if (controller.signal.aborted) return
          if (!answer.trim()) throw new Error('The AI assistant returned an empty answer')
          socket.emit('ai:done', {
            requestId: input.requestId,
            answer,
            sources,
          })
        } catch (error) {
          if (controller.signal.aborted) return
          socket.emit('ai:error', {
            requestId: input.requestId,
            message: error instanceof Error ? error.message : 'AI assistant failed',
          })
        } finally {
          if (activeRequests.get(input.requestId)?.controller === controller)
            activeRequests.delete(input.requestId)
        }
      })()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not start AI assistant'
      if (!ackSent) ack({ error: message })
      else socket.emit('ai:error', { requestId: data.requestId, message })
    }
  })

  socket.on('ai:cancel', ({ requestId }) => {
    const active = activeRequests.get(requestId)
    if (!active || active.socketId !== socket.id) return
    active.controller.abort()
    activeRequests.delete(requestId)
  })

  socket.on('disconnect', () => abortSocketRequests(socket.id))
}
