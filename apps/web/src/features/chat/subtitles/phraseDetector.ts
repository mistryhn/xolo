// Turns a stream of 100 ms audio frames into spoken phrases using loudness (RMS).
// Frames are only released once a phrase is confirmed as real speech, so short
// sounds like a cough or a click never leave the browser.

export type PhraseDetectorOptions = {
  // Loudness below this is always treated as silence (about -46 dBFS). Kept low because echo
  // cancellation and quiet laptop mics often leave speech around 0.01; the noise-floor check
  // below still ignores steady background noise.
  minThreshold: number
  // Speech must be this many times louder than the background noise floor.
  noiseMultiplier: number
  // Frames used at the start to measure background noise.
  calibrationFrames: number
  // Consecutive loud frames needed before a phrase starts.
  startFrames: number
  // Quiet frames kept before a phrase so the first syllable is not cut off.
  preRollFrames: number
  // Loud frames needed before a phrase is treated as speech and sent.
  minVoicedFrames: number
  // Quiet frames that end a phrase.
  endSilenceFrames: number
  // Longest phrase before it is sent anyway.
  maxPhraseFrames: number
}

export type PhraseEvent = { type: 'send'; frames: ArrayBuffer[] } | { type: 'flush' }

export const defaultPhraseDetectorOptions: PhraseDetectorOptions = {
  minThreshold: 0.005,
  noiseMultiplier: 2.5,
  calibrationFrames: 5,
  startFrames: 2,
  preRollFrames: 3,
  minVoicedFrames: 4,
  endSilenceFrames: 6,
  maxPhraseFrames: 100,
}

type Recent = { frame: ArrayBuffer; voiced: boolean }

export class PhraseDetector {
  private readonly options: PhraseDetectorOptions
  private state: 'idle' | 'pending' | 'streaming' = 'idle'
  private noiseFloor = Infinity
  private framesSeen = 0
  private recent: Recent[] = []
  private pending: ArrayBuffer[] = []
  private phraseFrames = 0
  private voicedFrames = 0
  private silentRun = 0

  constructor(options: Partial<PhraseDetectorOptions> = {}) {
    this.options = { ...defaultPhraseDetectorOptions, ...options }
  }

  push(frame: ArrayBuffer, rms: number): PhraseEvent[] {
    const voiced = this.classify(rms)
    if (this.state === 'idle') return this.pushIdle(frame, voiced)

    this.phraseFrames++
    if (voiced) {
      this.voicedFrames++
      this.silentRun = 0
    } else {
      this.silentRun++
    }

    if (this.state === 'pending') {
      this.pending.push(frame)
      if (this.voicedFrames >= this.options.minVoicedFrames) {
        this.state = 'streaming'
        const frames = this.pending
        this.pending = []
        return [{ type: 'send', frames }, ...this.checkEnd()]
      }
      if (this.silentRun >= this.options.endSilenceFrames) this.reset()
      return []
    }

    return [{ type: 'send', frames: [frame] }, ...this.checkEnd()]
  }

  // Ends the current phrase immediately, e.g. when subtitles are turned off.
  end(): PhraseEvent[] {
    const events: PhraseEvent[] = this.state === 'streaming' ? [{ type: 'flush' }] : []
    this.reset()
    return events
  }

  // Drops the current phrase without sending it, e.g. after a lost connection.
  reset() {
    this.state = 'idle'
    this.recent = []
    this.pending = []
    this.phraseFrames = 0
    this.voicedFrames = 0
    this.silentRun = 0
  }

  private pushIdle(frame: ArrayBuffer, voiced: boolean): PhraseEvent[] {
    this.recent.push({ frame, voiced })
    if (this.recent.length > this.options.preRollFrames + this.options.startFrames)
      this.recent.shift()

    const lastFrames = this.recent.slice(-this.options.startFrames)
    const started =
      lastFrames.length === this.options.startFrames && lastFrames.every((item) => item.voiced)
    if (!started) return []

    this.state = 'pending'
    this.pending = this.recent.map((item) => item.frame)
    this.phraseFrames = this.pending.length
    this.voicedFrames = this.recent.filter((item) => item.voiced).length
    this.silentRun = 0
    this.recent = []
    if (this.voicedFrames < this.options.minVoicedFrames) return []

    this.state = 'streaming'
    const frames = this.pending
    this.pending = []
    return [{ type: 'send', frames }]
  }

  private checkEnd(): PhraseEvent[] {
    if (
      this.silentRun < this.options.endSilenceFrames &&
      this.phraseFrames < this.options.maxPhraseFrames
    )
      return []
    this.reset()
    return [{ type: 'flush' }]
  }

  private classify(rms: number) {
    this.framesSeen++
    if (this.framesSeen <= this.options.calibrationFrames) {
      this.noiseFloor = Math.min(this.noiseFloor, rms)
      return false
    }
    if (!Number.isFinite(this.noiseFloor)) this.noiseFloor = rms
    const threshold = Math.max(
      this.options.minThreshold,
      this.noiseFloor * this.options.noiseMultiplier,
    )
    const voiced = rms > threshold
    // The noise floor drops quickly in quiet moments and rises slowly (over ~20 s),
    // so a steady fan or hum stops counting as speech while pauses between words
    // keep it from creeping up to speech level.
    const rate = rms < this.noiseFloor ? 0.3 : 0.005
    this.noiseFloor += (rms - this.noiseFloor) * rate
    return voiced
  }
}
