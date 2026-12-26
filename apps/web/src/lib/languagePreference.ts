import { supportedLanguages, type SupportedLanguage } from '@xolo/protocol'

// Shared by chat translation and call subtitles, so both start in the last language picked.
const STORAGE_KEY = 'xolo:language'

export function isSupportedLanguage(value: string): value is SupportedLanguage {
  return (supportedLanguages as readonly string[]).includes(value)
}

export function readPreferredLanguage(): SupportedLanguage {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored && isSupportedLanguage(stored)) return stored
  } catch {
    // Storage can be unavailable (private mode, blocked site data); fall back to the default.
  }
  return 'English'
}

export function savePreferredLanguage(language: SupportedLanguage) {
  try {
    localStorage.setItem(STORAGE_KEY, language)
  } catch {
    // Not remembering the choice is fine.
  }
}
