import { create } from 'zustand'
import type {
  Attachment,
  AttachmentStatusUpdate,
  CallNotes,
  MessageKind,
  ModerationResult,
} from '@xolo/protocol'
export type Message = {
  id: string
  chatId: string
  body: string
  alias: string
  senderId: string
  createdAt: string
  clientId: string
  reactions?: { emoji: string; count: number; reactedByMe: boolean }[]
  moderation?: ModerationResult | null
  attachments?: Attachment[]
  // Missing means a normal text message.
  kind?: MessageKind
  callNotes?: CallNotes | null
}
export type ReactionUpdate = {
  messageId: string
  emoji: string
  userId: string
  active: boolean
  count: number
}
export const useChatStore = create<{
  activeChatId: string | null
  messages: Message[]
  // Messages to scroll to once the open chat has loaded them (used by the digest panel).
  focusMessageIds: string[] | null
  setActive: (id: string | null) => void
  setFocusMessages: (ids: string[] | null) => void
  add: (m: Message) => void
  applyReaction: (reaction: ReactionUpdate, currentUserId: string) => void
  applyModeration: (messageId: string, moderation: ModerationResult | null) => void
  applyAttachmentStatus: (update: AttachmentStatusUpdate) => void
}>((set) => ({
  activeChatId: null,
  messages: [],
  focusMessageIds: null,
  setActive: (activeChatId) => set({ activeChatId, messages: [], focusMessageIds: null }),
  setFocusMessages: (focusMessageIds) => set({ focusMessageIds }),
  add: (m) =>
    set((s) => {
      if (m.chatId !== s.activeChatId) return s
      return s.messages.some((x) => x.id === m.id || x.clientId === m.clientId)
        ? s
        : { messages: [...s.messages, m] }
    }),
  applyReaction: (reaction, currentUserId) =>
    set((s) => ({
      messages: s.messages.map((message) => {
        if (message.id !== reaction.messageId) return message
        const current = message.reactions ?? []
        const found = current.find((item) => item.emoji === reaction.emoji)
        const next = current.filter((item) => item.emoji !== reaction.emoji)
        if (reaction.count > 0)
          next.push({
            emoji: reaction.emoji,
            count: reaction.count,
            reactedByMe:
              reaction.userId === currentUserId ? reaction.active : (found?.reactedByMe ?? false),
          })
        return { ...message, reactions: next }
      }),
    })),
  applyModeration: (messageId, moderation) =>
    set((s) => ({
      messages: s.messages.map((message) =>
        message.id === messageId ? { ...message, moderation } : message,
      ),
    })),
  applyAttachmentStatus: (update) =>
    set((s) => ({
      messages: s.messages.map((message) => {
        if (!message.attachments?.some((attachment) => attachment.id === update.attachmentId))
          return message
        return {
          ...message,
          attachments: message.attachments.map((attachment) =>
            attachment.id === update.attachmentId
              ? {
                  ...attachment,
                  scanStatus: update.scanStatus,
                  scanResult: update.scanResult,
                  scannedAt: update.scannedAt,
                }
              : attachment,
          ),
        }
      }),
    })),
}))
