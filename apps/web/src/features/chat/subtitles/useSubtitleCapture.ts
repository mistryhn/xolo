import { useEffect, useState } from 'react'
import { subtitleAudioFormat } from '@xolo/protocol'
import { socket } from '../../../lib/socket'
import { PhraseDetector, type PhraseEvent } from './phraseDetector'
import type { PcmCaptureOptions, PcmFrameMessage } from './pcm-capture.worklet'
import workletUrl from './pcm-capture.worklet.ts?worker&url'

const frameSamples = (subtitleAudioFormat.sampleRate * subtitleAudioFormat.frameMs) / 1000

// Streams the local microphone to the server as spoken phrases while enabled.
// Muting needs no special handling: a disabled track produces silence, which ends the phrase.
export function useSubtitleCapture({
  callId,
  stream,
  enabled,
}: {
  callId: string | null
  stream: MediaStream | null
  enabled: boolean
}) {
  const [error, setError] = useState<string | null>(null)
  const audioTrack = stream?.getAudioTracks()[0] ?? null

  useEffect(() => {
    if (!enabled || !callId || !audioTrack) return
    let cancelled = false
    let phraseFrames = 0
    const context = new AudioContext()
    const detector = new PhraseDetector()
    let source: MediaStreamAudioSourceNode | null = null
    let node: AudioWorkletNode | null = null

    const handle = (events: PhraseEvent[]) => {
      if (!events.length) return
      if (!socket.connected) {
        // Live subtitles are useless once stale, so drop the phrase instead of queueing it.
        detector.reset()
        phraseFrames = 0
        return
      }
      for (const event of events) {
        if (event.type === 'send') {
          for (const chunk of event.frames) socket.emit('subtitles:audio', { callId, chunk })
          phraseFrames += event.frames.length
        } else {
          socket.emit('subtitles:flush', { callId })
          console.info('[subtitles] phrase sent', {
            callId,
            durationMs: phraseFrames * subtitleAudioFormat.frameMs,
          })
          phraseFrames = 0
        }
      }
    }

    void (async () => {
      try {
        if (context.sampleRate < subtitleAudioFormat.sampleRate)
          throw new Error(`Unsupported audio sample rate ${context.sampleRate}`)
        await context.audioWorklet.addModule(workletUrl)
        if (cancelled) return
        source = context.createMediaStreamSource(new MediaStream([audioTrack]))
        const processorOptions: PcmCaptureOptions = {
          targetSampleRate: subtitleAudioFormat.sampleRate,
          frameSamples,
        }
        node = new AudioWorkletNode(context, 'pcm-capture', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          channelCount: 1,
          channelCountMode: 'explicit',
          processorOptions,
        })
        node.port.onmessage = (event: MessageEvent<PcmFrameMessage>) =>
          handle(detector.push(event.data.pcm, event.data.rms))
        // The worklet must be connected to the output to keep running; a zero gain keeps it silent.
        const mute = context.createGain()
        mute.gain.value = 0
        source.connect(node).connect(mute).connect(context.destination)
        await context.resume()
        setError(null)
        console.info('[subtitles] capture started', { callId, inputSampleRate: context.sampleRate })
      } catch (cause) {
        if (cancelled) return
        console.error('[subtitles] capture failed', {
          callId,
          error: cause instanceof Error ? cause.message : 'UnknownError',
        })
        setError('Subtitles could not use your microphone')
      }
    })()

    return () => {
      cancelled = true
      handle(detector.end())
      if (node) {
        node.port.onmessage = null
        node.disconnect()
      }
      source?.disconnect()
      void context.close().catch(() => undefined)
    }
  }, [audioTrack, callId, enabled])

  return { error }
}
