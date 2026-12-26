// Runs on the browser's audio thread. Downsamples microphone audio to mono 16-bit PCM
// and posts one frame (with its loudness) to the main thread every frameSamples samples.

// The AudioWorklet global scope is not part of TypeScript's DOM types.
declare const sampleRate: number
declare function registerProcessor(
  name: string,
  processor: new (options: AudioWorkletNodeOptions) => AudioWorkletProcessor,
): void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
  constructor(options?: AudioWorkletNodeOptions)
}

export type PcmCaptureOptions = { targetSampleRate: number; frameSamples: number }
export type PcmFrameMessage = { pcm: ArrayBuffer; rms: number }

class PcmCaptureProcessor extends AudioWorkletProcessor {
  // Input samples per output sample, e.g. 3 for 48 kHz -> 16 kHz.
  private readonly step: number
  private readonly frameSamples: number
  private position = 0
  private sum = 0
  private count = 0
  private frame: Int16Array
  private frameIndex = 0
  private sumSquares = 0

  constructor(options: AudioWorkletNodeOptions) {
    super(options)
    const { targetSampleRate, frameSamples } = options.processorOptions as PcmCaptureOptions
    this.step = sampleRate / targetSampleRate
    this.frameSamples = frameSamples
    this.frame = new Int16Array(frameSamples)
  }

  process(inputs: Float32Array[][]) {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    // Average the input samples that fall into each output sample. This acts as a
    // simple low-pass filter, which avoids most aliasing when downsampling speech.
    for (let i = 0; i < channel.length; i++) {
      this.sum += channel[i]
      this.count++
      this.position++
      if (this.position >= this.step) {
        this.pushSample(this.sum / this.count)
        this.sum = 0
        this.count = 0
        this.position -= this.step
      }
    }
    return true
  }

  private pushSample(value: number) {
    const clamped = Math.max(-1, Math.min(1, value))
    this.frame[this.frameIndex++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
    this.sumSquares += clamped * clamped
    if (this.frameIndex < this.frameSamples) return

    const message: PcmFrameMessage = {
      pcm: this.frame.buffer as ArrayBuffer,
      rms: Math.sqrt(this.sumSquares / this.frameSamples),
    }
    this.port.postMessage(message, [message.pcm])
    this.frame = new Int16Array(this.frameSamples)
    this.frameIndex = 0
    this.sumSquares = 0
  }
}

registerProcessor('pcm-capture', PcmCaptureProcessor)
