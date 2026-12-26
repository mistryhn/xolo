import { subtitleAudioFormat } from '@xolo/protocol'

const { sampleRate, channels, bitsPerSample } = subtitleAudioFormat
const BYTES_PER_SECOND = (sampleRate * channels * bitsPerSample) / 8
const MIN_PHRASE_MS = 400
const MAX_PHRASE_MS = 10_000
const MIN_PHRASE_BYTES = (BYTES_PER_SECOND * MIN_PHRASE_MS) / 1000
const MAX_PHRASE_BYTES = (BYTES_PER_SECOND * MAX_PHRASE_MS) / 1000

export function audioDurationMs(bytes: number) {
  return Math.round((bytes / BYTES_PER_SECOND) * 1000)
}

// Wraps raw PCM in a 44-byte WAV header so it plays in audio tools and AI APIs accept it.
export function pcmToWav(pcm: Buffer) {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(channels, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(BYTES_PER_SECOND, 28)
  header.writeUInt16LE((channels * bitsPerSample) / 8, 32)
  header.writeUInt16LE(bitsPerSample, 34)
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

// Quiet microphones make Gemini guess or return nothing, so each phrase is turned up until its
// loudest moment is near full volume. The 20x cap stops pure background noise being blown up.
const TARGET_PEAK = 0.9 * 32767
const MAX_GAIN = 20

export function normalizeVolume(pcm: Buffer) {
  let peak = 0
  for (let i = 0; i + 1 < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)))
  const gain = peak ? Math.min(TARGET_PEAK / peak, MAX_GAIN) : 1
  if (gain <= 1) return pcm
  const louder = Buffer.alloc(pcm.length)
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const sample = Math.round(pcm.readInt16LE(i) * gain)
    louder.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), i)
  }
  return louder
}

// Collects audio frames per speaker until the browser marks the end of a phrase.
export class PhraseBuffers {
  private phrases = new Map<string, { chunks: Buffer[]; bytes: number }>()

  // Returns a finished phrase early if it reaches the maximum length.
  append(key: string, chunk: Buffer) {
    const phrase = this.phrases.get(key) ?? { chunks: [], bytes: 0 }
    phrase.chunks.push(chunk)
    phrase.bytes += chunk.length
    this.phrases.set(key, phrase)
    return phrase.bytes >= MAX_PHRASE_BYTES ? this.take(key) : null
  }

  // Returns the buffered phrase, or null if there is none or it is too short to be speech.
  take(key: string) {
    const phrase = this.phrases.get(key)
    this.phrases.delete(key)
    if (!phrase || phrase.bytes < MIN_PHRASE_BYTES) return null
    return Buffer.concat(phrase.chunks, phrase.bytes)
  }

  drop(matches: (key: string) => boolean) {
    for (const key of this.phrases.keys()) if (matches(key)) this.phrases.delete(key)
  }
}
