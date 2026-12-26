import { useEffect, useState } from 'react'
import { supportedLanguages } from '@xolo/protocol'
import { isSupportedLanguage } from '../../../lib/languagePreference'
import type { SubtitlesController } from './useSubtitles'

// How long a line stays on screen once nobody is speaking.
const LINE_VISIBLE_MS = 7000
const VISIBLE_LINES = 2

type SubtitleProps = { subtitles: SubtitlesController; userId: string; peerName: string }

export function SubtitleCaptions({ subtitles, userId, peerName }: SubtitleProps) {
  const { lines, status } = subtitles
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!lines.length) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [lines.length])

  if (status !== 'on') return null
  const visible = lines
    .filter((line) => now - line.receivedAt < LINE_VISIBLE_MS)
    .slice(-VISIBLE_LINES)
  return (
    <div className="call-captions" aria-live="polite" aria-label="Subtitles">
      {visible.map((line) => {
        const mine = line.speakerId === userId
        // You read your own words as spoken; the other person's words in your language.
        const main = mine ? line.text : line.translated
        const original = !mine && line.translated !== line.text ? line.text : null
        return (
          <p key={line.seq} className="call-caption">
            <strong>{mine ? 'You' : peerName}</strong>
            {main}
            {original && <small>{original}</small>}
          </p>
        )
      })}
    </div>
  )
}

export function SubtitleButton({ subtitles, userId }: Omit<SubtitleProps, 'peerName'>) {
  const requestedByMe = subtitles.status === 'requested' && subtitles.changedBy === userId
  // While the other person's request is waiting, the answer buttons live in the prompt.
  if (subtitles.status === 'requested' && !requestedByMe) return null
  return (
    <button
      type="button"
      onClick={subtitles.status === 'off' ? subtitles.request : subtitles.stop}
      disabled={subtitles.pending}
      aria-pressed={subtitles.status === 'on'}
    >
      {subtitles.status === 'on'
        ? 'Subtitles off'
        : requestedByMe
          ? 'Cancel subtitles'
          : 'Subtitles'}
    </button>
  )
}

export function SubtitleBar({ subtitles, userId, peerName }: SubtitleProps) {
  const languagePicker = (
    <label className="call-subtitle-language">
      <span>Subtitles in</span>
      <select
        className="ai-select"
        value={subtitles.language}
        onChange={(e) => {
          if (isSupportedLanguage(e.target.value)) subtitles.setLanguage(e.target.value)
        }}
        disabled={subtitles.pending}
      >
        {supportedLanguages.map((language) => (
          <option key={language} value={language}>
            {language}
          </option>
        ))}
      </select>
    </label>
  )
  const error = subtitles.error && (
    <p className="call-subtitle-error" role="alert">
      {subtitles.error}
    </p>
  )

  if (subtitles.status === 'requested' && subtitles.changedBy !== userId)
    return (
      <div
        className="call-subtitles call-subtitle-prompt"
        role="group"
        aria-label="Subtitle request"
      >
        <p>
          <strong>{peerName} wants to turn on translated subtitles.</strong> What you both say will
          be sent to AI to be transcribed and translated. Subtitles are not saved, unless one of you
          turns on call notes, which you will both see.
        </p>
        <div className="call-subtitle-actions">
          {languagePicker}
          <span className="call-subtitle-answer">
            <button
              type="button"
              onClick={() => subtitles.respond(false)}
              disabled={subtitles.pending}
            >
              Decline
            </button>
            <button
              type="button"
              className="call-accept"
              onClick={() => subtitles.respond(true)}
              disabled={subtitles.pending}
            >
              Allow
            </button>
          </span>
        </div>
        {error}
      </div>
    )

  const message = subtitleMessage(subtitles, userId, peerName)
  return (
    <div className="call-subtitles">
      {languagePicker}
      {message && (
        <p className="call-subtitle-status" role="status">
          {message}
        </p>
      )}
      {error}
    </div>
  )
}

function subtitleMessage(subtitles: SubtitlesController, userId: string, peerName: string) {
  if (subtitles.status === 'requested') return `Waiting for ${peerName} to allow subtitles…`
  if (subtitles.status === 'on')
    return `Subtitles on. ${peerName}'s speech is shown in ${subtitles.language}.`
  const byMe = subtitles.changedBy === userId
  switch (subtitles.reason) {
    case 'declined':
      return byMe ? 'You declined subtitles.' : `${peerName} declined subtitles.`
    case 'timeout':
      return 'The subtitle request expired without an answer.'
    case 'stopped':
      return byMe ? 'You turned subtitles off.' : `${peerName} turned subtitles off.`
    case 'limit':
      return 'Subtitles stopped because this call reached its subtitle time limit.'
    case 'error':
      return "Subtitles stopped because speech couldn't be transcribed. Try again in a moment."
    default:
      return null
  }
}
