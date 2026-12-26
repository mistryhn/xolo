import dotenv from 'dotenv'
import { z } from 'zod'

dotenv.config({
  path: '../../.env',
})

const optionalString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
)

const envSchema = z
  .object({
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url().default('redis://localhost:6379'),
    JWT_SECRET: z.string().min(5),
    SERVER_PORT: z.coerce.number().int().positive().default(3000),
    WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
    ICE_SERVERS: z.string().default('[{"urls":"stun:stun.l.google.com:19302"}]'),
    CALL_SUBTITLES_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    CALL_SUBTITLES_MAX_MINUTES: z.coerce.number().int().positive().default(60),
    CALL_SUBTITLES_CONCURRENCY: z.coerce.number().int().positive().default(4),
    CALL_SUBTITLES_DEBUG_AUDIO_DIR: optionalString,
    // Call notes: subtitle lines saved during a call and turned into notes when it ends.
    CALL_NOTES_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    CALL_NOTES_MIN_LINES: z.coerce.number().int().positive().default(4),
    CALL_NOTES_MAX_LINES: z.coerce.number().int().positive().default(1000),
    CALL_NOTES_JOBS_PER_MINUTE: z.coerce.number().int().positive().default(6),
    // Longest time a transcript is kept when notes could not be written.
    CALL_NOTES_TRANSCRIPT_HOURS: z.coerce.number().int().positive().default(24),
    // "While you were away" digest. Shown when a user returns after DIGEST_AWAY_MINUTES.
    DIGEST_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    DIGEST_AWAY_MINUTES: z.coerce.number().int().positive().default(30),
    DIGEST_MIN_MESSAGES: z.coerce.number().int().positive().default(5),
    DIGEST_MAX_PER_DAY: z.coerce.number().int().positive().default(6),
    DIGEST_JOBS_PER_MINUTE: z.coerce.number().int().positive().default(6),
    DIGEST_RETENTION_DAYS: z.coerce.number().int().positive().default(7),
    AI_PROVIDER: z.enum(['gemini']).default('gemini'),
    AI_API_KEY: z.string().min(1),
    AI_MODEL: z.string().default('gemini-3.5-flash-lite'),
    AI_MEDIA_MODEL: optionalString,
    AI_TRANSCRIBE_MODEL: optionalString,
    AI_DIGEST_MODEL: optionalString,
    AI_CALL_NOTES_MODEL: optionalString,
    AI_EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
    AI_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1536),
    AI_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
    UPLOAD_DIR: z.string().min(1).default('./uploads'),
    MAX_UPLOAD_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(5 * 1024 * 1024),
    MAX_IMAGE_DIMENSION: z.coerce.number().int().positive().default(4096),
    MEDIA_SAFETY_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    MEDIA_SCAN_CONCURRENCY: z.coerce.number().int().positive().default(2),
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    S3_REGION: optionalString,
    S3_BUCKET: optionalString,
    S3_ACCESS_KEY_ID: optionalString,
    S3_SECRET_ACCESS_KEY: optionalString,
    S3_ENDPOINT: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().url().optional(),
    ),
    S3_FORCE_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  })
  .superRefine((data, ctx) => {
    if (data.STORAGE_DRIVER !== 's3') return
    if (!data.S3_REGION)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['S3_REGION'],
        message: 'S3_REGION is required when STORAGE_DRIVER=s3',
      })
    if (!data.S3_BUCKET)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['S3_BUCKET'],
        message: 'S3_BUCKET is required when STORAGE_DRIVER=s3',
      })
    if (Boolean(data.S3_ACCESS_KEY_ID) !== Boolean(data.S3_SECRET_ACCESS_KEY))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['S3_ACCESS_KEY_ID'],
        message: 'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be provided together',
      })
  })

export const env = envSchema.parse(process.env)
export const iceServers = z
  .array(
    z.object({
      urls: z.union([z.string(), z.array(z.string())]),
      username: z.string().optional(),
      credential: z.string().optional(),
    }),
  )
  .parse(JSON.parse(env.ICE_SERVERS))
export const hasTurnServer = iceServers.some((server) =>
  (Array.isArray(server.urls) ? server.urls : [server.urls]).some((url) =>
    /^(turn|turns):/i.test(url),
  ),
)
