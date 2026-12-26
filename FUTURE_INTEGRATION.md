# Future Integrations

This file tracks implemented AI features, future ideas, and the recommended next feature for Xolo.

## Post-Solution TODO (Urgent)

- [ ] **Replace S3 static IAM user credentials with an IAM role after the full solution is built.** The current S3 integration uses `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` for local development. Before production deployment, attach a least-privilege IAM role to the deployed compute resource (EC2/ECS/Lambda), remove static keys from production environment variables, and rotate/delete the development access key. Required S3 permissions remain `s3:PutObject`, `s3:GetObject`, and `s3:DeleteObject` on `attachments/*`.

## Implemented AI Features

### Messaging Assistance

- **Smart Reply Suggestions** — Show 2–3 context-aware quick replies for the latest message.
- **Message Rewriting** — Improve tone and clarity (formal, casual, shorter, friendlier).
- **Chat Summarization** — Summarize long conversations or unread messages for a quick catch-up.
- **AI Translation** — Translate incoming messages inline and optionally translate outgoing drafts.
- **Compose Assist** — Continue writing or generate a draft from bullet points.

### Search & Organization

- **Semantic Chat Search** — Search messages by meaning rather than exact keywords.
- **Smart Action Items** — Extract tasks, dates, and reminders from conversations.
- **In-chat AI Assistant with RAG** — Ask questions about the current conversation and get streamed answers with source citations.

### Media

- **Image Attachments** — Upload and share JPEG, PNG, and WebP images with protected participant-only delivery.
- **Media Safety Detection** — Scan uploaded images asynchronously with Gemini multimodal moderation using BullMQ/Redis. Images start `pending`, then become `safe`, `flagged`, or `failed`; only `safe` bytes are served, status updates stream over Socket.IO, failed scans retry with exponential backoff, and the backend recovers pending scans on startup and periodically. Use `pnpm --filter @xolo/server media:scan-backfill` to enqueue legacy `pending`/`failed` rows.

### Calls

- **Live Translated Subtitles** — Show live subtitles during 1:1 video calls, translated into each viewer's chosen language. Both participants must agree; each browser captures its own microphone with an AudioWorklet, detects phrases by pauses, and streams 16 kHz PCM over Socket.IO. The server transcribes and translates each phrase in one Gemini call and sends lines to both people. Nothing is stored unless call notes are on, subtitles stop automatically at a per-call time limit or after repeated failures, and audio is rate limited per connection. Quiet phrases are turned up before transcription, and broken `\u` escapes in Gemini's JSON are repaired.
- **Live Call Notes** — While subtitles are on, either person can turn on notes; both see a "Notes on" badge and either can stop them. Transcribed lines are saved only while notes are on. When the call ends, a BullMQ job writes a summary, decisions, and action items with one Gemini call and posts them into the chat as a `call_notes` message (plain-text body for search, RAG, previews, and digests; structured notes for the card). The transcript is deleted once the notes are posted and is never kept longer than `CALL_NOTES_TRANSCRIPT_HOURS`. Includes retries with a fallback card, a per-call line limit, a jobs-per-minute limiter, and recovery of calls cut off by a server restart.

### Notifications

- **Unread Counts** — Track a `last_read_at` per chat member. The browser reports the newest message it has shown while visible; the server only moves the read point forward and syncs unread badges to every open tab.
- **Smart Notification Digest** — When a user returns after `DIGEST_AWAY_MINUTES` (all tabs offline, or a hidden tab becomes visible), a BullMQ job ranks the unread chats and writes a "While you were away" digest with one Gemini call. Message refs map back to real IDs so the panel can jump to them. In-app only (Socket.IO + REST). Each absence triggers once, with a daily limit, a jobs-per-minute limiter, a minimum message count, a per-user on/off switch, retention cleanup, and a plain fallback digest when AI fails. Flagged messages and images are never sent to AI.

### Safety & Moderation

- **Spam/Scam Detection** — Flag phishing attempts and suspicious links or messages in real time.
- **Toxicity & Harassment Detection** — Warn or blur abusive messages with user controls.
- **Flagged Message Controls** — Hide flagged messages by default and let users reveal them manually.

## Recommended Next Feature

### RAG Assistant Follow-Ups

Extend the implemented in-chat assistant so it remembers conversations and can take actions:

- Persistent assistant history in a separate database table
- `@ai` mentions and an AI bot participant
- Tool/function calling for search, summaries, and action items
- Optional AI answer moderation

New concepts:

- Storing AI conversations separately from chat messages
- Letting the model call server functions (tool calling) and feeding results back
- Checking AI output before it is shown

This builds on semantic search, the streaming assistant, and the structured call notes and digests, which are now searchable context.

## Other Level-Up Options

### Call Notes Follow-Ups

Found while building Live Call Notes:

- **Notes without subtitles** — A transcribe-only mode with its own consent prompt, for people who want notes but not on-screen subtitles.
- **Notes language per person** — Notes are written in the language of the person who turned them on; offer a translated copy for the other person.
- **Edit or regenerate notes** — Let either person fix a summary or ask for a new version.
- **Action items as reminders** — Turn call action items into reminders or a shared task list.

### Digest Follow-Ups

Found while building the Smart Notification Digest:

- **More delivery channels** — Email or web push for users who do not open the app; the digest is in-app only today.
- **"New messages" divider** — Use `last_read_at` to show where unread messages start when a chat opens.
- **Digest language** — Write the digest in the reader's preferred language instead of the main language of the messages.
- **Group chats** — Only private chats are listed in the app today, so only they are included. Include group chats when the app lists them.

### Live Subtitle Follow-Ups

Found while testing live subtitles:

- **Per-minute request budget** — Each phrase is one Gemini request. Skip phrases (instead of failing) when close to the provider's requests-per-minute limit, so free-tier keys degrade gracefully.
- **Spoken-language hint** — Pass each speaker's chosen language to Gemini as a hint, so short or unclear clips are not guessed as the wrong language.
- **State resync after reconnect** — Calls and subtitle sessions live in server memory. After a server restart, browsers still show the call as connected; add a way to resync or end the call cleanly.

### Word-by-Word Streaming Subtitles

Replace phrase-by-phrase subtitles with true streaming speech-to-text (Gemini Live or Google Speech-to-Text streaming) for lower latency and partial results.

## Lower-Novelty Ideas

- **Auto Chat Titles/Topics** — Generate a short topic from recent messages. This is a standard LLM call and can be implemented later as a small enhancement.
- **Important Message Prioritization** — Highlight individual messages that likely need a reply inside the chat view. The digest already marks whole chats that need you.

## Recommended Order

1. RAG Assistant Follow-Ups
2. Word-by-Word Streaming Subtitles
3. Digest Follow-Ups
4. Call Notes Follow-Ups
5. Auto Chat Titles/Topics
