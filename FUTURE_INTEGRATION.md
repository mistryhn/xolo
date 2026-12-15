# Future Integrations

This file tracks potential features and integrations for Xolo that are not yet implemented.

## AI Features

### Messaging Assistance

- **Smart Reply Suggestions** — Show 2–3 context-aware quick replies for the latest message.
- **Message Rewriting** — Improve tone and clarity (formal, casual, shorter, friendlier).
- **Chat Summarization** — Summarize long conversations or unread messages for a quick catch-up.
- **AI Translation** — Translate incoming messages inline and optionally translate outgoing drafts.
- **Compose Assist** — Continue writing or generate a draft from bullet points.

### Search & Organization

- **Semantic Chat Search** — Search messages by meaning rather than exact keywords.
- **Smart Action Items** — Extract tasks, dates, and reminders from conversations.
- **Auto Chat Titles/Topics** — Generate a title or topic label from conversation content.

### Safety & Moderation

- **Spam/Scam Detection** — Flag phishing attempts and suspicious links or messages in real time.
- **Toxicity & Harassment Detection** — Warn or blur abusive messages with user controls.
- **Media Safety Detection** — NSFW detection for uploaded images or media.

### Calls

- **Live Call Transcription & Notes** — Transcribe video calls and produce summaries with action items.
- **Real-time Captions** — Accessibility captions during WebRTC calls.
- **In-chat AI Assistant** — Mention an AI assistant in a chat to ask questions about the conversation.

### Personalization & Notifications

- **Smart Notification Digest** — Summarize missed messages into a single notification.
- **Important Message Prioritization** — Highlight messages that likely need a reply.
- **AI Bot Participant** — Allow an AI participant in chats to answer questions or draft responses.

### Suggested Starting Set

The lowest-effort, highest-value features to implement first:

1. Smart Reply Suggestions
2. AI Translation
3. Chat Summarization
4. Message Rewriting

These require a message-history → LLM endpoint and a small UI surface, with semantic search and scam detection as natural follow-ups.
