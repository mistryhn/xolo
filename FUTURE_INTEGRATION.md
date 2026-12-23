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

### Safety & Moderation

- **Spam/Scam Detection** — Flag phishing attempts and suspicious links or messages in real time.
- **Toxicity & Harassment Detection** — Warn or blur abusive messages with user controls.
- **Flagged Message Controls** — Hide flagged messages by default and let users reveal them manually.

## Recommended Next Feature

### Real-time Captions and Live Call Notes

Transcribe WebRTC calls and generate notes or action items.

New concepts to learn:

- Audio capture with WebRTC and AudioWorklet
- Audio chunking and streaming
- Speech-to-text streaming
- Low-latency caption rendering
- Speaker diarization
- Call summary generation

This is the most advanced option and should follow the completed image attachments and media safety pipeline.

## Other Level-Up Options

### Smart Notification Digest

Summarize missed messages into a single digest.

New concepts:

- Background jobs and scheduling
- Redis-backed queues
- Message ranking and prioritization
- Batching and rate limiting
- Digest delivery channels

This is valuable but introduces less new AI learning than multimodal processing.

### RAG Assistant Follow-Ups

Extend the implemented in-chat assistant with:

- Persistent assistant history in a separate database table
- `@ai` mentions and an AI bot participant
- Tool/function calling for search, summaries, and action items
- Optional AI answer moderation

## Lower-Novelty Ideas

- **Auto Chat Titles/Topics** — Generate a short topic from recent messages. This is a standard LLM call and can be implemented later as a small enhancement.
- **Important Message Prioritization** — Highlight messages that likely need a reply. This is mostly classification and ranking.

## Recommended Order

1. Real-time Captions and Live Call Notes
2. Smart Notification Digest
3. RAG Assistant Follow-Ups
4. Auto Chat Titles/Topics
