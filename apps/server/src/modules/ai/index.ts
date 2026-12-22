import { env } from '../../config/env.js'
import { geminiProvider } from './gemini.js'
import type { AiProvider } from './types.js'

export const ai: AiProvider = (() => {
  switch (env.AI_PROVIDER) {
    case 'gemini':
      return geminiProvider
  }
})()

export type { AiProvider, GenerateTextInput, StreamTextInput } from './types.js'
