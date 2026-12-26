export type GenerateTextInput = {
  // Defaults to AI_MODEL.
  model?: string
  system?: string
  prompt: string
  maxOutputTokens?: number
  temperature?: number
  responseFormat?: 'text' | 'json'
}

export type StreamTextInput = GenerateTextInput & { signal?: AbortSignal }

export type ModerateImageInput = {
  mimeType: string
  data: Buffer
}

export type TranscribeAudioInput = {
  mimeType: string
  data: Buffer
  targetLanguage: string
  timeoutMs?: number
}

export interface AiProvider {
  generateText(input: GenerateTextInput): Promise<string>
  streamText(input: StreamTextInput): AsyncIterable<string>
  embed(texts: string[]): Promise<number[][]>
  moderateImage(input: ModerateImageInput): Promise<string>
  transcribeAndTranslate(input: TranscribeAudioInput): Promise<string>
}
