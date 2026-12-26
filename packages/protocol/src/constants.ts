// Plain values with no zod dependency, so the web app can import them without bundling every schema.
export const supportedLanguages = [
  'English',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Hindi',
  'Bengali',
  'Arabic',
  'Chinese',
  'Japanese',
  'Russian',
  'Urdu',
] as const

// Call subtitles: browsers stream 16 kHz mono 16-bit PCM in 100 ms frames.
export const subtitleAudioFormat = {
  sampleRate: 16000,
  channels: 1,
  bitsPerSample: 16,
  frameMs: 100,
  maxFrameBytes: 8192,
} as const

export type SupportedLanguage = (typeof supportedLanguages)[number]
