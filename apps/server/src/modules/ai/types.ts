export type GenerateTextInput = {
  system?: string
  prompt: string
  maxOutputTokens?: number
  temperature?: number
  responseFormat?: 'text' | 'json'
}

export type StreamTextInput = GenerateTextInput & { signal?: AbortSignal }

export interface AiProvider {
  generateText(input: GenerateTextInput): Promise<string>
  streamText(input: StreamTextInput): AsyncIterable<string>
  embed(texts: string[]): Promise<number[][]>
}
