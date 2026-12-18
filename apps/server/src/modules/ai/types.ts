export type GenerateTextInput = {
  system?: string
  prompt: string
  maxOutputTokens?: number
  temperature?: number
  responseFormat?: 'text' | 'json'
}

export interface AiProvider {
  generateText(input: GenerateTextInput): Promise<string>
  embed(texts: string[]): Promise<number[][]>
}
