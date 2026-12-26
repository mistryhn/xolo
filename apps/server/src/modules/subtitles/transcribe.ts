import { subtitleTranscriptionSchema, type SupportedLanguage } from '@xolo/protocol'
import { env } from '../../config/env.js'
import { ai } from '../ai/index.js'
import { parseJson } from '../ai/service.js'
import { normalizeVolume, pcmToWav } from './audio.js'

// Subtitles are only useful while the conversation is still on that sentence.
const TRANSCRIBE_TIMEOUT_MS = 8000
const STALE_AFTER_MS = 6000
const RETRY_DELAY_MS = 500

let running = 0
const waiting: Array<() => void> = []

// Limits how many phrases are sent to Gemini at once; the rest wait in order.
async function withSlot<T>(task: () => Promise<T>) {
  if (running < env.CALL_SUBTITLES_CONCURRENCY) running++
  else await new Promise<void>((resolve) => waiting.push(resolve))
  try {
    return await task()
  } finally {
    // Hand the slot straight to the next phrase so a new arrival cannot jump the queue.
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

// Returns null when the phrase waited too long in the queue to be worth showing.
export async function transcribePhrase(pcm: Buffer, targetLanguage: SupportedLanguage) {
  const queuedAt = Date.now()
  return withSlot(async () => {
    if (Date.now() - queuedAt > STALE_AFTER_MS) return null
    const wav = pcmToWav(normalizeVolume(pcm))
    const request = () =>
      ai.transcribeAndTranslate({
        mimeType: 'audio/wav',
        data: wav,
        targetLanguage,
        timeoutMs: TRANSCRIBE_TIMEOUT_MS,
      })
    let response: string
    try {
      response = await request()
    } catch (error) {
      // Gemini sometimes rejects requests during short demand spikes; retry once if still useful.
      // A used-up quota (429) won't recover in half a second, so retrying would only waste a request.
      const quotaExceeded = (error as { statusCode?: number }).statusCode === 429
      if (quotaExceeded || Date.now() - queuedAt > STALE_AFTER_MS - RETRY_DELAY_MS) throw error
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
      response = await request()
    }
    const parsed = subtitleTranscriptionSchema.safeParse(parseJson(response))
    if (!parsed.success) throw new Error('AI returned an invalid transcription')
    return parsed.data
  })
}
