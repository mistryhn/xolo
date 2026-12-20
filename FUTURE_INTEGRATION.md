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

### Safety & Moderation

- **Spam/Scam Detection** — Flag phishing attempts and suspicious links or messages in real time.
- **Toxicity & Harassment Detection** — Warn or blur abusive messages with user controls.
- **Flagged Message Controls** — Hide flagged messages by default and let users reveal them manually.

## Recommended Next Feature

### In-chat AI Assistant with RAG

Add an assistant that can answer questions about the current conversation, such as:

- "What did we decide about the launch date?"
- "Summarize what I missed."
- "What tasks were assigned to me?"
- "Find the message where we discussed pricing."

This is the strongest next step because it builds directly on the semantic search work instead of repeating the existing prompt-to-JSON pattern.

#### New concepts to learn

- **Retrieval-Augmented Generation (RAG)** — Retrieve relevant messages first, then give only that context to the model.
- **Context assembly and token budgeting** — Choose the best messages without exceeding the model context window.
- **Streaming responses** — Show the answer as it is generated using SSE or Socket.IO.
- **Citations** — Link each answer back to the source messages.
- **Prompt-injection defenses** — Treat retrieved chat messages as untrusted data, not instructions.
- **Optional tool/function calling** — Let the assistant call internal tools such as semantic search, summaries, or action-item extraction.

#### Existing building blocks

- `messages.embedding` and pgvector search
- `searchChat` for retrieving relevant messages
- `ai.generateText` for the final answer
- Existing moderation results for filtering unsafe content
- Shared protocol schemas for request/response validation

#### Suggested scope

1. Add an "Ask AI" button or `@ai` mention in a chat.
2. Retrieve the most relevant messages with vector search.
3. Add a small amount of recent conversation context.
4. Generate a concise answer with citations.
5. Stream the answer into the UI.
6. Save the AI response as a normal chat message or a separate assistant message.
7. Restrict access to chat participants and rate-limit requests.
8. Add prompt-injection and unsafe-content guardrails.

#### Why not Auto Chat Titles next?

Auto Chat Titles/Topics is useful, but it is a standard prompt-to-JSON call with no new technical learning. It can remain a small follow-up feature.

## Other Level-Up Options

### Media Safety Detection

Add NSFW and unsafe-image detection for uploaded media.

New concepts:

- Multimodal AI input
- Image uploads and object storage
- Asynchronous processing queues
- Blur-until-reviewed moderation flows
- File validation and size limits

This requires building image attachments first, so it is a larger scope than the RAG assistant.

### Real-time Captions and Live Call Notes

Transcribe WebRTC calls and generate notes or action items.

New concepts:

- Audio capture with WebRTC and AudioWorklet
- Audio chunking and streaming
- Speech-to-text streaming
- Low-latency caption rendering
- Speaker diarization
- Call summary generation

This is the most advanced option and should come after the assistant and media pipeline work.

### Smart Notification Digest

Summarize missed messages into a single digest.

New concepts:

- Background jobs and scheduling
- Redis-backed queues
- Message ranking and prioritization
- Batching and rate limiting
- Digest delivery channels

This is valuable but introduces less new AI learning than RAG or multimodal processing.

## Lower-Novelty Ideas

- **Auto Chat Titles/Topics** — Generate a short topic from recent messages. This is a standard LLM call and can be implemented later as a small enhancement.
- **Important Message Prioritization** — Highlight messages that likely need a reply. This is mostly classification and ranking.
- **AI Bot Participant** — A broader version of the RAG assistant with a persistent bot identity.

## Recommended Order

1. In-chat AI Assistant with RAG
2. Media Safety Detection
3. Real-time Captions and Live Call Notes
4. Smart Notification Digest
5. Auto Chat Titles/Topics
