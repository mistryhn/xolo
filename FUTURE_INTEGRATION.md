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

- **Live Translated Subtitles** — Show live subtitles during 1:1 video calls, translated into each viewer's chosen language. Both participants must agree; each browser captures its own microphone with an AudioWorklet, detects phrases by pauses, and streams 16 kHz PCM over Socket.IO. The server transcribes and translates each phrase in one Gemini call and sends lines to both people. Nothing is stored, subtitles stop automatically at a per-call time limit or after repeated failures, and audio is rate limited per connection. Quiet phrases are turned up before transcription, and broken `\u` escapes in Gemini's JSON are repaired.

### Notifications

- **Unread Counts** — Track a `last_read_at` per chat member. The browser reports the newest message it has shown while visible; the server only moves the read point forward and syncs unread badges to every open tab.
- **Smart Notification Digest** — When a user returns after `DIGEST_AWAY_MINUTES` (all tabs offline, or a hidden tab becomes visible), a BullMQ job ranks the unread chats and writes a "While you were away" digest with one Gemini call. Message refs map back to real IDs so the panel can jump to them. In-app only (Socket.IO + REST). Each absence triggers once, with a daily limit, a jobs-per-minute limiter, a minimum message count, a per-user on/off switch, retention cleanup, and a plain fallback digest when AI fails. Flagged messages and images are never sent to AI.

### Safety & Moderation

- **Spam/Scam Detection** — Flag phishing attempts and suspicious links or messages in real time.
- **Toxicity & Harassment Detection** — Warn or blur abusive messages with user controls.
- **Flagged Message Controls** — Hide flagged messages by default and let users reveal them manually.

## Recommended Next Feature

### Live Call Notes

Extend the implemented translated subtitles by saving call transcripts and generating notes after the call.

- Persist call sessions and transcript lines
- Generate a summary, decisions, and action items with a BullMQ job when the call ends
- Post notes into the chat as a `call_notes` message so semantic search and the RAG assistant can find them
- Transcript retention and cleanup

New concepts:

- Storing consented call data and a retention policy for it
- Turning a stream of short lines into one structured document
- New message types alongside normal chat messages

This reuses the subtitle pipeline, the BullMQ pattern from media safety and the digest, and the action-item prompts.

## Other Level-Up Options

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

### RAG Assistant Follow-Ups

Extend the implemented in-chat assistant with:

- Persistent assistant history in a separate database table
- `@ai` mentions and an AI bot participant
- Tool/function calling for search, summaries, and action items
- Optional AI answer moderation

## Lower-Novelty Ideas

- **Auto Chat Titles/Topics** — Generate a short topic from recent messages. This is a standard LLM call and can be implemented later as a small enhancement.
- **Important Message Prioritization** — Highlight individual messages that likely need a reply inside the chat view. The digest already marks whole chats that need you.

## Recommended Order

1. Live Call Notes
2. RAG Assistant Follow-Ups
3. Word-by-Word Streaming Subtitles
4. Digest Follow-Ups
5. Auto Chat Titles/Topics
