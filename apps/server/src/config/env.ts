import dotenv from 'dotenv'
import { z } from 'zod'

dotenv.config({
  path: '../../.env',
})

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(5),
  SERVER_PORT: z.coerce.number().int().positive().default(3000),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  ICE_SERVERS: z.string().default('[{"urls":"stun:stun.l.google.com:19302"}]'),
  AI_PROVIDER: z.enum(['gemini']).default('gemini'),
  AI_API_KEY: z.string().min(1),
  AI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  AI_EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
  AI_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1536),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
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
