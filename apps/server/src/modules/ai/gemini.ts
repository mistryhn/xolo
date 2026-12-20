import { env } from '../../config/env.js'
import type { AiProvider, GenerateTextInput } from './types.js'

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta'

type GeminiError = { error?: { message?: string; status?: string } }
type GeminiGenerateResponse = {
  candidates?: { content?: { parts?: { text?: string }[] } }[]
} & GeminiError
type GeminiEmbedResponse = {
  embeddings?: { values?: number[] }[]
} & GeminiError

async function geminiFetch<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${GEMINI_BASE_URL}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.AI_API_KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(env.AI_TIMEOUT_MS),
  })

  const payload = (await response.json().catch(() => null)) as T | null
  if (!response.ok || !payload) {
    const error = payload as GeminiError | null
    const message = error?.error?.message ?? `Gemini request failed with status ${response.status}`
    const err = new Error(message) as Error & { statusCode?: number }
    err.statusCode = response.status === 429 ? 429 : 502
    throw err
  }
  return payload
}

export const geminiProvider: AiProvider = {
  async generateText({
    system,
    prompt,
    maxOutputTokens,
    temperature,
    responseFormat,
  }: GenerateTextInput) {
    const payload = await geminiFetch<GeminiGenerateResponse>(
      `models/${encodeURIComponent(env.AI_MODEL)}:generateContent`,
      {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        generationConfig: {
          ...(maxOutputTokens ? { maxOutputTokens } : {}),
          ...(temperature !== undefined ? { temperature } : {}),
          ...(responseFormat === 'json' ? { responseMimeType: 'application/json' } : {}),
        },
      },
    )

    const text = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('')
      .trim()
    if (!text) throw new Error('Gemini returned an empty response')
    return text
  },

  async embed(texts: string[]) {
    if (!texts.length) return []
    // console.log('texts', texts)
    const results: number[][] = []
    for (let start = 0; start < texts.length; start += 100) {
      const batch = texts.slice(start, start + 100)

      const payload = await geminiFetch<GeminiEmbedResponse>(
        `models/${encodeURIComponent(env.AI_EMBEDDING_MODEL)}:batchEmbedContents`,
        {
          requests: batch.map((text) => ({
            model: `models/${env.AI_EMBEDDING_MODEL}`,
            content: { parts: [{ text }] },
            outputDimensionality: env.AI_EMBEDDING_DIMENSIONS,
          })),
        },
      )
      const embeddings = payload.embeddings?.map((embedding) => embedding.values ?? [])
      if (!embeddings?.length) throw new Error('Gemini returned no embeddings')
      results.push(...embeddings)
    }
    return results
  },
}
