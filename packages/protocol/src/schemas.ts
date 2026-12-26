import { z } from 'zod'
import { supportedLanguages } from './constants.js'

export const emailSchema = z.string().email().max(254)
export const passwordSchema = z.string().min(8).max(128)
export const registerSchema = z.object({
  name: z.string().trim().min(2).max(60),
  email: emailSchema,
  password: passwordSchema,
})
export const loginSchema = z.object({ email: emailSchema, password: passwordSchema })
export const createChatSchema = z.object({ recipientId: z.string().uuid() })
export const attachmentIdSchema = z.string().uuid()
export const mediaScanStatusSchema = z.enum(['pending', 'scanning', 'safe', 'flagged', 'failed'])
export const mediaModerationResultSchema = z.object({
  nsfw: z.boolean(),
  violence: z.boolean(),
  hate: z.boolean(),
  selfHarm: z.boolean(),
  illegal: z.boolean(),
  severity: z.enum(['none', 'low', 'medium', 'high']),
  reason: z.string().trim().max(300).default(''),
})
export const attachmentSchema = z.object({
  id: z.string().uuid(),
  mimeType: z.string().trim().min(1).max(64),
  sizeBytes: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  url: z.string().trim().min(1),
  scanStatus: mediaScanStatusSchema,
  scanResult: mediaModerationResultSchema.nullable(),
  scannedAt: z.string().datetime().nullable(),
})
export const attachmentStatusSchema = z.object({
  attachmentId: z.string().uuid(),
  scanStatus: mediaScanStatusSchema,
  scanResult: mediaModerationResultSchema.nullable(),
  scannedAt: z.string().datetime().nullable(),
})
export const messageSchema = z
  .object({
    chatId: z.string().uuid(),
    body: z.string().trim().max(1000).default(''),
    clientId: z.string().uuid(),
    attachmentIds: z.array(z.string().uuid()).max(3).default([]),
  })
  .refine((value) => value.body.length > 0 || value.attachmentIds.length > 0, {
    message: 'Message must contain text or an image',
    path: ['body'],
  })
export const sendMessageSchema = z
  .object({
    body: z.string().trim().max(1000).default(''),
    clientId: z.string().uuid(),
    attachmentIds: z.array(z.string().uuid()).max(3).default([]),
  })
  .refine((value) => value.body.length > 0 || value.attachmentIds.length > 0, {
    message: 'Message must contain text or an image',
    path: ['body'],
  })
export const reactionSchema = z.object({
  messageId: z.string().uuid(),
  emoji: z.string().trim().min(1).max(16),
})
export const aiSuggestionsSchema = z.object({
  suggestions: z.array(z.string().trim().min(1).max(160)).min(1).max(3),
})
export const rewriteTones = ['shorter', 'friendlier', 'formal', 'casual'] as const
export const rewriteSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  tone: z.enum(rewriteTones).default('casual'),
})
export const rewriteResultSchema = z.object({
  text: z.string().trim().min(1).max(1000),
})
export const translateSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  targetLanguage: z.string().trim().min(2).max(40),
})
export const translateResultSchema = z.object({
  text: z.string().trim().min(1).max(2000),
})
export const composeSchema = z.object({
  notes: z.string().trim().min(1).max(1000),
  tone: z.enum(rewriteTones).default('casual'),
})
export const composeResultSchema = z.object({
  text: z.string().trim().min(1).max(1000),
})
export const chatSummarySchema = z.object({
  summary: z.string().trim().min(1).max(4000),
})
export const actionItemSchema = z.object({
  text: z.string().trim().min(1).max(300),
  dueDate: z.string().trim().max(80).nullable().default(null),
  assignee: z.string().trim().max(80).nullable().default(null),
})
export const actionItemsResultSchema = z.object({
  items: z.array(actionItemSchema).max(10),
})
export const moderationResultSchema = z.object({
  spam: z.boolean(),
  scam: z.boolean(),
  toxicity: z.boolean(),
  harassment: z.boolean(),
  severity: z.enum(['none', 'low', 'medium', 'high']),
  reason: z.string().trim().max(300).default(''),
})
export const searchSchema = z.object({
  query: z.string().trim().min(2).max(200),
  limit: z.number().int().min(1).max(30).default(10),
})
export const searchResultSchema = z.object({
  id: z.string().uuid(),
  body: z.string(),
  alias: z.string(),
  senderId: z.string().uuid(),
  createdAt: z.string(),
  similarity: z.number().min(0).max(1),
  moderation: moderationResultSchema.nullable(),
})
export const assistantAskSchema = z.object({
  chatId: z.string().uuid(),
  requestId: z.string().uuid(),
  question: z.string().trim().min(2).max(500),
})
export const assistantSourceSchema = z.object({
  messageId: z.string().uuid(),
  body: z.string(),
  alias: z.string(),
  createdAt: z.string(),
  similarity: z.number().min(0).max(1).default(0),
})
export const subtitleStatuses = ['off', 'requested', 'on'] as const
export const subtitleOffReasons = ['declined', 'timeout', 'stopped', 'limit', 'error'] as const
export const subtitleLanguageSchema = z.enum(supportedLanguages)
export const subtitleLanguageInputSchema = z.object({
  callId: z.string().uuid(),
  language: subtitleLanguageSchema,
})
export const subtitleConsentSchema = z
  .object({
    callId: z.string().uuid(),
    allow: z.boolean(),
    language: subtitleLanguageSchema.optional(),
  })
  .refine((value) => !value.allow || value.language, {
    message: 'Choose a subtitle language',
    path: ['language'],
  })
export const subtitleCallSchema = z.object({ callId: z.string().uuid() })
export const subtitleStateSchema = z.object({
  callId: z.string().uuid(),
  status: z.enum(subtitleStatuses),
  changedBy: z.string().uuid().nullable(),
  reason: z.enum(subtitleOffReasons).nullable(),
})
// What Gemini returns for one spoken phrase; empty text means no clear speech.
export const subtitleTranscriptionSchema = z.object({
  text: z.string().trim().max(1000).default(''),
  language: z.string().trim().max(40).default(''),
  translated: z.string().trim().max(2000).default(''),
})
export const subtitleLineSchema = z.object({
  callId: z.string().uuid(),
  seq: z.number().int().nonnegative(),
  speakerId: z.string().uuid(),
  text: z.string().trim().min(1).max(1000),
  language: z.string().trim().min(1).max(40),
  translated: z.string().trim().min(1).max(2000),
  targetLanguage: subtitleLanguageSchema,
})
// The newest message the reader has seen in a chat; everything up to it counts as read.
export const chatReadSchema = z.object({
  chatId: z.string().uuid(),
  messageId: z.string().uuid(),
})
export const digestPriorities = ['high', 'normal'] as const
// "ai" digests come from Gemini; "fallback" digests are built from counts and snippets.
export const digestSources = ['ai', 'fallback'] as const
export const digestItemSchema = z.object({
  chatId: z.string().uuid(),
  chatName: z.string(),
  summary: z.string(),
  priority: z.enum(digestPriorities),
  messageCount: z.number().int().nonnegative(),
  // Messages the summary is based on, so the UI can jump to them.
  messageIds: z.array(z.string().uuid()),
  latestAt: z.string(),
})
export const digestSchema = z.object({
  id: z.string().uuid(),
  headline: z.string(),
  items: z.array(digestItemSchema),
  messageCount: z.number().int().nonnegative(),
  chatCount: z.number().int().nonnegative(),
  source: z.enum(digestSources),
  periodStart: z.string(),
  periodEnd: z.string(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
})
export const digestSettingsInputSchema = z.object({ enabled: z.boolean() })
export const digestSettingsSchema = z.object({
  enabled: z.boolean(),
  // False when the server has DIGEST_ENABLED=false.
  available: z.boolean(),
  awayMinutes: z.number().int().positive(),
})
// Sent when a tab becomes visible again after being hidden for a long time.
export const digestResumeSchema = z.object({
  hiddenSince: z.string().datetime({ offset: true }),
})
// "call_notes" messages carry structured notes written from a call's saved subtitles.
export const messageKinds = ['text', 'call_notes'] as const
export const callNotesStatuses = ['off', 'on'] as const
// "subtitles-off": notes need subtitles, so they pause when subtitles stop.
export const callNotesOffReasons = ['stopped', 'subtitles-off', 'limit', 'error'] as const
export const callNotesInputSchema = z.object({ callId: z.string().uuid() })
export const callNotesStateSchema = z.object({
  callId: z.string().uuid(),
  status: z.enum(callNotesStatuses),
  changedBy: z.string().uuid().nullable(),
  reason: z.enum(callNotesOffReasons).nullable(),
})
// "fallback" notes are posted when the AI could not write notes after several tries.
export const callNotesSources = ['ai', 'fallback'] as const
export const callNotesContentSchema = z.object({
  summary: z.string().trim().min(1).max(2000),
  decisions: z.array(z.string().trim().min(1).max(300)).max(10),
  actionItems: z.array(actionItemSchema).max(10),
})
export const callNotesSchema = callNotesContentSchema.extend({
  callId: z.string().uuid(),
  // The person who turned notes on; the notes message is posted in their name.
  startedBy: z.string().uuid(),
  startedAt: z.string(),
  endedAt: z.string(),
  lineCount: z.number().int().nonnegative(),
  language: z.string(),
  source: z.enum(callNotesSources),
})
export type Attachment = z.infer<typeof attachmentSchema>
export type MediaScanStatus = z.infer<typeof mediaScanStatusSchema>
export type MediaModerationResult = z.infer<typeof mediaModerationResultSchema>
export type AttachmentStatusUpdate = z.infer<typeof attachmentStatusSchema>
export type RegisterInput = z.infer<typeof registerSchema>
export type LoginInput = z.infer<typeof loginSchema>
export type CreateChatInput = z.infer<typeof createChatSchema>
export type AiSuggestions = z.infer<typeof aiSuggestionsSchema>
export type RewriteInput = z.infer<typeof rewriteSchema>
export type RewriteTone = (typeof rewriteTones)[number]
export type TranslateInput = z.infer<typeof translateSchema>
export type ComposeInput = z.infer<typeof composeSchema>
export type ModerationResult = z.infer<typeof moderationResultSchema>
export type ActionItem = z.infer<typeof actionItemSchema>
export type SearchInput = z.infer<typeof searchSchema>
export type SearchResult = z.infer<typeof searchResultSchema>
export type AssistantAskInput = z.infer<typeof assistantAskSchema>
export type AssistantSource = z.infer<typeof assistantSourceSchema>
export type SubtitleStatus = (typeof subtitleStatuses)[number]
export type SubtitleOffReason = (typeof subtitleOffReasons)[number]
export type SubtitleLanguageInput = z.infer<typeof subtitleLanguageInputSchema>
export type SubtitleConsentInput = z.infer<typeof subtitleConsentSchema>
export type SubtitleState = z.infer<typeof subtitleStateSchema>
export type SubtitleLine = z.infer<typeof subtitleLineSchema>
export type SubtitleTranscription = z.infer<typeof subtitleTranscriptionSchema>
export type ChatReadInput = z.infer<typeof chatReadSchema>
export type DigestPriority = (typeof digestPriorities)[number]
export type DigestSource = (typeof digestSources)[number]
export type DigestItem = z.infer<typeof digestItemSchema>
export type Digest = z.infer<typeof digestSchema>
export type DigestSettingsInput = z.infer<typeof digestSettingsInputSchema>
export type DigestSettings = z.infer<typeof digestSettingsSchema>
export type DigestResumeInput = z.infer<typeof digestResumeSchema>
export type MessageKind = (typeof messageKinds)[number]
export type CallNotesStatus = (typeof callNotesStatuses)[number]
export type CallNotesOffReason = (typeof callNotesOffReasons)[number]
export type CallNotesInput = z.infer<typeof callNotesInputSchema>
export type CallNotesState = z.infer<typeof callNotesStateSchema>
export type CallNotesSource = (typeof callNotesSources)[number]
export type CallNotesContent = z.infer<typeof callNotesContentSchema>
export type CallNotes = z.infer<typeof callNotesSchema>
