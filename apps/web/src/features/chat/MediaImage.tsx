import { useEffect, useState } from 'react'
import type { Attachment } from '@xolo/protocol'

const api = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

export function MediaImage({ attachment, token }: { attachment: Attachment; token: string }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const safe = attachment.scanStatus === 'safe'

  useEffect(() => {
    if (!safe) return
    let active = true
    let objectUrl: string | null = null
    const controller = new AbortController()
    fetch(`${api}${attachment.url}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load image')
        return response.blob()
      })
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setSrc(objectUrl)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [attachment.id, attachment.url, safe, token])

  if (!safe) {
    const reason = attachment.scanResult?.reason?.trim()
    if (attachment.scanStatus === 'flagged')
      return (
        <div
          className="message-image-placeholder message-image-flagged"
          title={reason || undefined}
        >
          <span>Image hidden by safety checks</span>
          {reason && <small>{reason}</small>}
        </div>
      )
    if (attachment.scanStatus === 'failed')
      return (
        <div className="message-image-placeholder message-image-failed">
          <span>Image could not be verified. Please re-upload.</span>
        </div>
      )
    return (
      <div className="message-image-placeholder message-image-pending">
        <span>Checking image...</span>
      </div>
    )
  }

  if (failed) return <div className="message-image-error">Image unavailable</div>
  if (!src) return <div className="message-image-loading">Loading image…</div>
  return (
    <img
      className="message-image"
      src={src}
      alt={`Shared image ${attachment.id.slice(0, 8)}`}
      width={attachment.width}
      height={attachment.height}
    />
  )
}
