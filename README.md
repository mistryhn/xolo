# Xolo

Xolo is a full-stack realtime chat application with video calls, presence, typing indicators, and resilient networking for slow/unstable connections.

## Features

- **Realtime Messaging** - Instant messaging between users via Socket.IO with message deduplication
- **Online/Offline Status** - See when users are online (green dot) or when they were last seen
- **Typing Indicators** - Know when the other person is typing with real-time updates
- **Message Date Separators** - Messages grouped by Today/Yesterday/specific dates
- **Video Calls** - WebRTC-powered peer-to-peer video calls with ICE/STUN/TURN support
- **Reactions** - React to messages with emojis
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
- **Live Translated Subtitles** - Show what each person says during a video call, translated into the viewer's chosen language; both people must agree and nothing is saved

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
AI_EMBEDDING_MODEL=gemini-embedding-001
AI_EMBEDDING_DIMENSIONS=1536
AI_TIMEOUT_MS=20000
```

Semantic search uses `pgvector` with 1536-dimensional embeddings and an HNSW index. New messages are embedded automatically; existing messages can be embedded with the backfill script. The in-chat AI assistant retrieves relevant and recent messages, streams Gemini responses over Socket.IO, and links answers back to source messages.

Set `AI_MEDIA_MODEL` to override the model used for image safety scans, and `AI_TRANSCRIBE_MODEL` to override the model used for call subtitles; when empty, both fall back to `AI_MODEL`.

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
- Audio, transcripts, and translations are not saved. Subtitle state lives in server memory and is cleared when subtitles stop or the call ends.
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
