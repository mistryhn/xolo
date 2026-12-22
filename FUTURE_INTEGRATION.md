# Future Integrations

This file tracks implemented AI features, future ideas, and the recommended next feature for Xolo.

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

### Safety & Moderation

- **Spam/Scam Detection** — Flag phishing attempts and suspicious links or messages in real time.
- **Toxicity & Harassment Detection** — Warn or blur abusive messages with user controls.
- **Flagged Message Controls** — Hide flagged messages by default and let users reveal them manually.

## Recommended Next Feature

### Media Safety Detection

Add NSFW and unsafe-image detection for uploaded media.

New concepts to learn:

- Multimodal AI input
- Image uploads and object storage
- Asynchronous processing queues
- Blur-until-reviewed moderation flows
- File validation and size limits

Image attachments are now implemented. Media Safety Detection adds NSFW and unsafe-image scanning, asynchronous processing, and blur-until-reviewed controls.

## Other Level-Up Options

### Real-time Captions and Live Call Notes

Transcribe WebRTC calls and generate notes or action items.

New concepts:

- Audio capture with WebRTC and AudioWorklet
- Audio chunking and streaming
- Speech-to-text streaming
- Low-latency caption rendering
- Speaker diarization
- Call summary generation

This is the most advanced option and should come after the media pipeline work.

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

1. Media Safety Detection
2. Real-time Captions and Live Call Notes
3. Smart Notification Digest
4. RAG Assistant Follow-Ups
5. Auto Chat Titles/Topics
