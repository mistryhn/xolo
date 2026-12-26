# Xolo

Xolo is a full-stack realtime chat application with video calls, presence, typing indicators, and resilient networking for slow/unstable connections.

## Features

- **Realtime Messaging** - Instant messaging between users via Socket.IO with message deduplication
- **Online/Offline Status** - See when users are online (green dot) or when they were last seen
- **Typing Indicators** - Know when the other person is typing with real-time updates
- **Message Date Separators** - Messages grouped by Today/Yesterday/specific dates
- **Video Calls** - WebRTC-powered peer-to-peer video calls with ICE/STUN/TURN support
- **Reactions** - React to messages with emojis
- **Unread Counts** - Per-chat unread badges and a total in the tab title, kept in sync across tabs
- **Image Attachments** - Upload and share JPEG, PNG, and WebP images with protected media access and AI safety scanning
- **Dark/Light Theme** - Toggle between themes
- **Secure Auth** - JWT-based authentication with Argon2 password hashing

## AI Features

Xolo includes AI-powered chat assistance using Google Gemini:

- **Smart Reply Suggestions** - Generate 2–3 context-aware replies for the latest message
- **Message Rewriting** - Rewrite drafts as shorter, friendlier, formal, or casual
- **AI Translation** - Translate messages and outgoing drafts into multiple languages
- **Compose Assist** - Turn notes or bullet points into a complete message
- **Chat Summarization** - Summarize long conversations for a quick catch-up
- **Smart Action Items** - Extract tasks, due dates, and assignees from conversations
- **Semantic Chat Search** - Search messages by meaning using Gemini embeddings, pgvector, and an HNSW index
- **In-chat AI Assistant** - Ask questions about the current conversation and receive streamed answers with source citations
- **Safety Moderation** - Detect spam, scams, toxicity, and harassment in real time; flagged messages are hidden by default
- **Image Safety Moderation** - Scan uploaded images with Gemini multimodal moderation; pending and flagged images stay hidden
- **Live Translated Subtitles** - Show what each person says during a video call, translated into the viewer's chosen language; both people must agree, and nothing is saved unless call notes are on
- **Live Call Notes** - Turn on notes during a subtitled call; when the call ends, a summary, decisions, and action items are posted into the chat, where search and the AI assistant can find them
- **Smart Notification Digest** - When you come back after being away, a "While you were away" panel summarizes what you missed, marks chats that need you, and jumps to the messages it is based on

AI features require a Google Gemini API key. See [AI Configuration](#ai-configuration).

## Slow Network Resilience

- **Socket Reconnection** - Auto-reconnect with exponential backoff (infinite attempts)
- **Connection Awareness** - UI banner shows offline/reconnecting status
- **Message Queuing** - Messages sent while offline are queued and auto-sent on reconnect
- **Request Timeouts & Retries** - HTTP requests have timeouts with retry logic for 5xx errors
- **Room Resync** - On reconnect, automatically rejoin rooms and refresh data
- **Presence Grace Period** - Delayed offline marking prevents false offline status on transient drops
- **Typing Resilience** - Client-side timeouts clear stale typing indicators

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Zustand, Socket.IO Client
- **Backend**: Fastify, TypeScript, Socket.IO, Drizzle ORM
- **Database**: PostgreSQL 16 with pgvector
- **Vector Search**: Gemini embeddings with pgvector HNSW indexing
- **AI**: Google Gemini (`generateContent`, `streamGenerateContent`, and `batchEmbedContents`)
- **AI Assistant**: RAG retrieval with streamed responses and source citations
- **Media**: Sharp validation and re-encoding, private S3 or local storage, authenticated image delivery, and BullMQ safety scanning
- **Queue**: BullMQ with Redis for asynchronous media safety scans
- **Cache/Realtime**: Redis (for presence, typing, Socket.IO adapter, and BullMQ queues)
- **Protocol**: Shared types/schemas in `@xolo/protocol`

## Prerequisites

- Node.js 18+
- pnpm 9+
- PostgreSQL 16 with pgvector (provided by Docker Compose)
- Redis

## Getting Started

1. **Clone and install dependencies**

```bash
git clone <repo-url>
cd xolo
pnpm install
```

2. **Configure environment**

```bash
cp .env.example .env
# Edit .env with your database/redis/JWT settings
```

3. **Start databases**

```bash
docker compose up -d
```

4. **Run migrations**

```bash
pnpm db:migrate
```

5. **Backfill embeddings for existing messages (optional)**

```bash
pnpm --filter @xolo/server embeddings:backfill
```

6. **Start development servers**

```bash
pnpm dev
```

The web app runs on `http://localhost:5173` and the API on `http://localhost:3000`.

## Environment Variables

See `.env.example` for all configuration options including:

- Database connection
- Redis URL
- JWT secret
- Web origin
- ICE servers for WebRTC (STUN/TURN)
- Google Gemini API key, model, media model, transcription model, and embedding settings
- Call subtitle settings (on/off switch, time limit per call, and concurrency)
- Call notes settings (on/off switch, minimum and maximum lines, rate limit, and transcript retention)
- Catch-up digest settings (on/off switch, away time, minimum messages, daily limit, rate limit, and retention)
- Upload directory, maximum upload size, maximum image dimensions, and media safety settings
- S3 bucket and credential settings for object storage

## AI Configuration

AI features require a Google Gemini API key:

```env
AI_PROVIDER=gemini
AI_API_KEY=your-api-key
AI_MODEL=gemini-3.5-flash-lite
AI_MEDIA_MODEL=
AI_TRANSCRIBE_MODEL=
AI_DIGEST_MODEL=
AI_CALL_NOTES_MODEL=
AI_EMBEDDING_MODEL=gemini-embedding-001
AI_EMBEDDING_DIMENSIONS=1536
AI_TIMEOUT_MS=20000
```

Semantic search uses `pgvector` with 1536-dimensional embeddings and an HNSW index. New messages are embedded automatically; existing messages can be embedded with the backfill script. The in-chat AI assistant retrieves relevant and recent messages, streams Gemini responses over Socket.IO, and links answers back to source messages.

Set `AI_MEDIA_MODEL` to override the model used for image safety scans, `AI_TRANSCRIBE_MODEL` for call subtitles, `AI_DIGEST_MODEL` for the catch-up digest, and `AI_CALL_NOTES_MODEL` for call notes; when empty, they fall back to `AI_MODEL`.

## Image Attachments

Images are uploaded through `POST /api/uploads` and served through the authenticated `GET /api/media/:attachmentId` endpoint. The server validates magic bytes, re-encodes images with Sharp to strip metadata, and rejects unsupported or oversized files. Media can be stored locally or in a private S3 bucket.

Accepted formats:

- JPEG
- PNG
- WebP

Limits:

- 5 MB per image
- 3 images per message
- 4096 px maximum dimension
- Image-only messages are supported

Uploaded images are scanned asynchronously for safety. New images start as `pending`, then become `safe`, `flagged`, or `failed`. Only `safe` image bytes are served; pending, flagged, and failed images render placeholders in the UI. Socket.IO emits `attachment:status` updates when a scan completes. Pending and failed scans are retried through BullMQ; orphaned images older than 24 hours are cleaned up.

Relevant environment variables:

```env
MEDIA_SAFETY_ENABLED=true
MEDIA_SCAN_CONCURRENCY=2

STORAGE_DRIVER=s3
S3_REGION=ap-south-1
S3_BUCKET=xolo-media-app
S3_ACCESS_KEY_ID=your-access-key-id
S3_SECRET_ACCESS_KEY=your-secret-access-key
S3_ENDPOINT=
S3_FORCE_PATH_STYLE=false

MAX_UPLOAD_BYTES=5242880
MAX_IMAGE_DIMENSION=4096
```

Use `STORAGE_DRIVER=local` and `UPLOAD_DIR=./uploads` for local disk storage. For AWS, leave `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` empty when using an IAM role, and leave `S3_ENDPOINT` empty. For S3-compatible providers such as Cloudflare R2 or MinIO, set `S3_ENDPOINT` and configure `S3_FORCE_PATH_STYLE` as required by the provider. Keep the bucket private; the backend remains the authenticated media proxy.

## Testing on Slow Networks

Chrome DevTools → Network → Throttling to test:

- Slow 3G / Fast 3G
- Offline mode (messages queue and send on reconnect)
- Connection drops mid-call

## Live Call Subtitles

During a connected video call, either person can click **Subtitles**. The other person sees a request explaining that what they both say will be sent to AI, and can allow or decline it; unanswered requests expire after 30 seconds. Each person picks the language they want to read, so one person can speak Hindi while the other reads English.

How it works:

1. Each browser captures only its own microphone with an AudioWorklet, converting it to 16 kHz mono 16-bit PCM in 100 ms frames.
2. A small voice detector in the browser sends only phrases of speech (with a short lead-in) and skips silence, so quiet periods cost nothing.
3. The server collects each phrase (0.4–10 seconds), turns quiet phrases up to a consistent volume, wraps it as WAV, and asks Gemini to transcribe it and translate it into the listener's language in one call.
4. The line is sent to both people over Socket.IO. Speakers see their own words; listeners see the translation with the original underneath.

Privacy and limits:

- Audio is only processed while both people have agreed, and only for the current call.
- Audio and translations are never saved. Transcripts are saved only while call notes are on (see below). Subtitle state lives in server memory and is cleared when subtitles stop or the call ends.
- Subtitles turn off automatically after `CALL_SUBTITLES_MAX_MINUTES` in one call, or after three phrases in a row fail to transcribe.
- Each connection is rate limited, and at most `CALL_SUBTITLES_CONCURRENCY` phrases are sent to Gemini at once; phrases that wait too long are skipped instead of showing late.

Relevant environment variables:

```env
CALL_SUBTITLES_ENABLED=true
CALL_SUBTITLES_MAX_MINUTES=60
CALL_SUBTITLES_CONCURRENCY=4
AI_TRANSCRIBE_MODEL=
```

For development only, set `CALL_SUBTITLES_DEBUG_AUDIO_DIR=./subtitle-debug` to save each phrase the server receives as a WAV file so you can listen to the audio quality. Leave it unset everywhere else, since it writes call audio to disk, and delete the folder when you are done.

Gemini quota: every spoken phrase is one Gemini request, and a normal conversation produces a phrase every few seconds per person. The Gemini free tier (15 requests per minute for `gemini-3.5-flash-lite`) is not enough for a continuous conversation; when the quota runs out, phrases fail and subtitles switch off after three failures in a row. Use a paid tier, or set `AI_TRANSCRIBE_MODEL` to a model with a higher limit, for real use.

Testing tips:

- Test with two devices if you can. Two tabs on one computer share one microphone, so every sentence is subtitled twice, and Chrome's echo cancellation turns your voice down because the other tab plays it back.
- On one computer, press **Mute** in one tab so only the other tab listens, and mute the site's sound (right-click the tab, then **Mute site**).
- The dev server restarts when server files change, which drops calls in progress. Start a new call after a restart.

## Live Call Notes

While subtitles are on, either person can click **Take notes**. Both people see a **Notes on** badge with a red dot and a line saying who turned notes on, and either person can click **Stop notes** at any time. When the call ends, a **Call notes** card with a summary, decisions, and action items appears in the chat for both people.

How it works:

1. **Saving.** Notes are written from subtitle lines, so they need subtitles, which both people already agreed to. While notes are on, each transcribed line (speaker, original text, language, and time) is saved to `call_transcript_lines`. Lines spoken before notes were turned on, or while they were off, are not saved. Turning subtitles off pauses notes.
2. **Trigger.** When the call ends, the server waits for lines still being saved, then queues a BullMQ job on the `call-notes` queue (one job per call, rate limited by `CALL_NOTES_JOBS_PER_MINUTE`).
3. **Writing.** The job sends the whole transcript to Gemini in one request and asks for JSON: a short summary, decisions, and action items with an assignee and due date. Notes are written in the subtitle language of the person who turned notes on. The transcript is treated as untrusted data, and invalid decisions or tasks are dropped. Very long transcripts keep their start and end.
4. **Posting.** The notes are saved as a message with `kind = 'call_notes'`, posted in the name of the person who turned notes on. The message body holds a plain-text version, so chat previews, semantic search, the AI assistant, and digests can use it. The structured notes are stored in `messages.call_notes` and shown as a card.

Privacy and limits:

- The transcript is deleted as soon as the notes are posted, or when there is too little to write notes from (fewer than `CALL_NOTES_MIN_LINES` lines). Only the notes are kept.
- If Gemini fails, the job retries twice; after the last try a short card says the notes could not be written, and the transcript is deleted.
- Transcripts are never kept longer than `CALL_NOTES_TRANSCRIPT_HOURS`, even if notes could not be written. An hourly job deletes old transcripts and re-queues calls that were cut off by a server restart.
- Notes stop after `CALL_NOTES_MAX_LINES` lines in one call.

Relevant environment variables:

```env
CALL_NOTES_ENABLED=true
CALL_NOTES_MIN_LINES=4
CALL_NOTES_MAX_LINES=1000
CALL_NOTES_JOBS_PER_MINUTE=6
CALL_NOTES_TRANSCRIPT_HOURS=24
AI_CALL_NOTES_MODEL=
```

Testing tip: start a call, turn on subtitles, click **Take notes**, and say at least four sentences between you before ending the call. The notes appear in the chat a few seconds later.

## Smart Notification Digest

When you come back after being away, a **While you were away** panel appears at the top of the chat list. It summarizes the unread messages you missed, marks chats that need you with **Needs you**, and each **Open chat** link jumps to the messages the summary is based on. The bell next to the theme toggle turns digests on or off for your account.

A digest is built when all of these are true:

- You were away for at least `DIGEST_AWAY_MINUTES`: every tab was closed or offline (measured from your last-seen time), or a tab stayed open but hidden and you switched back to it.
- At least `DIGEST_MIN_MESSAGES` new messages from other people arrived that you have not read and that no earlier digest covered.
- You have had fewer than `DIGEST_MAX_PER_DAY` digests in the last 24 hours, and digests are turned on.

How it works:

1. **Read tracking.** Each chat member has a `last_read_at`. While the tab is visible, the browser reports the newest message it has shown (`chat:read`). The server only moves the read point forward and sends the new unread count to every open tab (`chat:unread`).
2. **Trigger.** When you reconnect after a long absence, or a long-hidden tab becomes visible (`digest:resume`), the server queues a BullMQ job on the `notification-digest` queue. Each absence is handled once, so extra tabs and page reloads do not trigger again. Only one job per user can wait at a time, and the worker is rate limited by `DIGEST_JOBS_PER_MINUTE`.
3. **Build.** The worker collects new messages in your private chats and ranks the chats by mentions of your name, urgent words, questions, message count, and how recent they are. The newest messages from the top 8 chats go to Gemini in one request. Each message gets a short ref (`M1`, `M2`) that is mapped back to the real message ID afterwards.
4. **Delivery.** The digest is saved and pushed to your tabs (`digest:ready`). The app also asks for `GET /api/digests/latest` on load, so a digest built while you were offline still shows. Dismissing it calls `POST /api/digests/:id/read` and hides it in your other tabs.

Safety and limits:

- Text from messages flagged by moderation is never sent to AI (they still count as new messages). Images are never sent either; images that passed the safety scan appear only as "[sent an image]".
- Only chats you are still in are included, and the prompt treats every message as untrusted data.
- If Gemini fails or returns invalid JSON, a plain digest is saved instead: counts plus the latest message from each chat.
- Digests older than `DIGEST_RETENTION_DAYS` are deleted every hour.

Relevant environment variables:

```env
DIGEST_ENABLED=true
DIGEST_AWAY_MINUTES=30
DIGEST_MIN_MESSAGES=5
DIGEST_MAX_PER_DAY=6
DIGEST_JOBS_PER_MINUTE=6
DIGEST_RETENTION_DAYS=7
AI_DIGEST_MODEL=
```

Testing tip: set `DIGEST_AWAY_MINUTES=1` and `DIGEST_MIN_MESSAGES=1` in `.env`, close your tab (or switch to another tab) for a minute, send a few messages from another account, then come back.

## Scripts

- `pnpm dev` - Start both web and server in dev mode
- `pnpm build` - Build all packages
- `pnpm typecheck` - Type check all packages
- `pnpm lint` - Lint with ESLint
- `pnpm db:generate` - Generate migrations
- `pnpm db:migrate` - Run migrations
- `pnpm --filter @xolo/server embeddings:backfill` - Generate embeddings for existing messages
- `pnpm --filter @xolo/server media:scan-backfill` - Enqueue pending/failed image safety scans

## License

MIT
