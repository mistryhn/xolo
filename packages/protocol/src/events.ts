import type {
  AssistantAskInput,
  AssistantSource,
  Attachment,
  AttachmentStatusUpdate,
  CallNotes,
  CallNotesInput,
  CallNotesState,
  ChatReadInput,
  Digest,
  DigestResumeInput,
  MessageKind,
  ModerationResult,
  SubtitleConsentInput,
  SubtitleLanguageInput,
  SubtitleLine,
  SubtitleState,
} from './schemas.js'

export type PresenceState = { online: boolean; lastSeenAt: string | null }

export type ServerToClientEvents = {
  'call:incoming': (data: {
    callId: string
    chatId: string
    fromUserId: string
    fromName: string
  }) => void
  'call:accepted': (data: { callId: string; chatId: string }) => void
  'call:declined': (data: { callId: string; chatId: string }) => void
  'call:ended': (data: {
    callId: string
    chatId: string
    reason: 'ended' | 'timeout' | 'disconnected'
  }) => void
  'call:signal': (data: {
    callId: string
    chatId: string
    fromUserId: string
    description?: { type: 'offer' | 'answer'; sdp: string }
    candidate?: {
      candidate: string
      sdpMid: string | null
      sdpMLineIndex: number | null
      usernameFragment?: string | null
    }
  }) => void
  'subtitles:state': (data: SubtitleState) => void
  'subtitles:line': (data: SubtitleLine) => void
  'call-notes:state': (data: CallNotesState) => void
  'chat:message': (data: {
    id: string
    chatId: string
    body: string
    alias: string
    senderId: string
    createdAt: string
    clientId: string
    attachments: Attachment[]
    // Left out for normal text messages.
    kind?: MessageKind
    callNotes?: CallNotes | null
  }) => void
  'chat:reaction': (data: {
    messageId: string
    emoji: string
    userId: string
    active: boolean
    count: number
  }) => void
  'chat:moderation': (data: {
    messageId: string
    chatId: string
    moderation: ModerationResult | null
  }) => void
  'attachment:status': (data: AttachmentStatusUpdate) => void
  'chat:participant': (data: { chatId: string; alias: string; action: 'joined' | 'left' }) => void
  'chat:available': () => void
  // Sent to every tab of the reader so badges stay in sync.
  'chat:unread': (data: { chatId: string; unreadCount: number; lastReadAt: string }) => void
  'digest:ready': (data: Digest) => void
  'digest:read': (data: { digestId: string }) => void
  'ai:start': (data: { requestId: string; chatId: string; sources: AssistantSource[] }) => void
  'ai:chunk': (data: { requestId: string; text: string }) => void
  'ai:done': (data: { requestId: string; answer: string; sources: AssistantSource[] }) => void
  'ai:error': (data: { requestId: string; message: string }) => void
  'presence:update': (data: { userId: string } & PresenceState) => void
  'typing:update': (data: { chatId: string; userId: string; typing: boolean }) => void
  'error:message': (data: { code: string; message: string }) => void
}
export type ClientToServerEvents = {
  'call:ice-config': (
    ack: (result: { iceServers: IceServer[]; hasTurnServer: boolean }) => void,
  ) => void
  'call:invite': (
    data: { chatId: string },
    ack: (result: { callId: string } | { error: string }) => void,
  ) => void
  'call:accept': (
    data: { callId: string },
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'call:decline': (data: { callId: string }) => void
  'call:cancel': (data: { callId: string }) => void
  'call:end': (data: { callId: string }) => void
  'call:signal': (data: {
    callId: string
    description?: { type: 'offer' | 'answer'; sdp: string }
    candidate?: {
      candidate: string
      sdpMid: string | null
      sdpMLineIndex: number | null
      usernameFragment?: string | null
    }
  }) => void
  'subtitles:request': (
    data: SubtitleLanguageInput,
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'subtitles:consent': (
    data: SubtitleConsentInput,
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'subtitles:language': (data: SubtitleLanguageInput) => void
  'subtitles:audio': (data: { callId: string; chunk: ArrayBuffer | Uint8Array }) => void
  'subtitles:flush': (data: { callId: string }) => void
  'subtitles:stop': (data: { callId: string }) => void
  'call-notes:start': (
    data: CallNotesInput,
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'call-notes:stop': (
    data: CallNotesInput,
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'chat:join': (
    data: { chatId: string },
    ack: (result: { alias: string } | { error: string }) => void,
  ) => void
  'chat:leave': (data: { chatId: string }) => void
  'chat:read': (
    data: ChatReadInput,
    ack: (result: { ok: true; unreadCount: number } | { error: string }) => void,
  ) => void
  'digest:resume': (data: DigestResumeInput) => void
  'chat:created': (
    data: { chatId: string },
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'chat:message': (
    data: { chatId: string; body?: string; clientId: string; attachmentIds?: string[] },
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'chat:reaction': (
    data: { messageId: string; emoji: string },
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'typing:start': (data: { chatId: string }) => void
  'typing:stop': (data: { chatId: string }) => void
  'ai:ask': (
    data: AssistantAskInput,
    ack: (result: { ok: true } | { error: string }) => void,
  ) => void
  'ai:cancel': (data: { requestId: string }) => void
}

export type IceServer = { urls: string | string[]; username?: string; credential?: string }
