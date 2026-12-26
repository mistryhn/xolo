import { useCallback, useEffect, useState } from 'react'
import type { Digest, DigestSettings } from '@xolo/protocol'
import { socket } from '../../lib/socket'
import { fetchWithRetry } from '../../lib/fetchWithRetry'

const api = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

async function request<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetchWithRetry(`${api}/api/digests${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      authorization: `Bearer ${token}`,
    },
    timeout: 10000,
    retries: 1,
  })
  const json = await response.json().catch(() => null)
  if (!response.ok) throw new Error(json?.error?.message ?? 'Digest request failed')
  return json?.data as T
}

export function useDigest(token: string | null) {
  // State is stored with the token it belongs to, so logging out (or switching
  // accounts) never shows the previous user's digest.
  const [digestState, setDigestState] = useState<{ token: string; digest: Digest | null }>()
  const [settingsState, setSettingsState] = useState<{ token: string; settings: DigestSettings }>()
  const digest = token && digestState?.token === token ? digestState.digest : null
  const settings = token && settingsState?.token === token ? settingsState.settings : null
  const setDigest = useCallback(
    (next: Digest | null) => {
      if (token) setDigestState({ token, digest: next })
    },
    [token],
  )

  // Load on login and after every reconnect: a digest may have been built while offline.
  useEffect(() => {
    if (!token) return
    const load = () => {
      void request<Digest | null>('/latest', token)
        .then((data) => setDigestState({ token, digest: data }))
        .catch(() => undefined)
      void request<DigestSettings>('/settings', token)
        .then((data) => setSettingsState({ token, settings: data }))
        .catch(() => undefined)
    }
    const receiveDigest = (data: Digest) => setDigestState({ token, digest: data })
    const receiveRead = ({ digestId }: { digestId: string }) =>
      setDigestState((current) =>
        current?.digest?.id === digestId ? { ...current, digest: null } : current,
      )
    load()
    socket.on('digest:ready', receiveDigest)
    socket.on('digest:read', receiveRead)
    socket.on('connect', load)
    return () => {
      socket.off('digest:ready', receiveDigest)
      socket.off('digest:read', receiveRead)
      socket.off('connect', load)
    }
  }, [token])

  // A tab can stay connected while the user is away from the screen. When it becomes
  // visible again after a long time, ask the server whether a digest is worth building.
  const watchIdle = Boolean(settings?.enabled && settings.available)
  const awayMinutes = settings?.awayMinutes ?? 0
  useEffect(() => {
    if (!watchIdle) return
    let hiddenSince = document.visibilityState === 'hidden' ? Date.now() : null
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenSince = Date.now()
        return
      }
      if (hiddenSince && Date.now() - hiddenSince >= awayMinutes * 60_000 && socket.connected)
        socket.emit('digest:resume', { hiddenSince: new Date(hiddenSince).toISOString() })
      hiddenSince = null
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [watchIdle, awayMinutes])

  const dismiss = useCallback(async () => {
    if (!token || !digest) return
    setDigest(null)
    await request(`/${digest.id}/read`, token, { method: 'POST' }).catch(() => undefined)
  }, [token, digest, setDigest])

  const setEnabled = useCallback(
    async (enabled: boolean) => {
      if (!token) return
      const next = await request<DigestSettings>('/settings', token, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      })
      setSettingsState({ token, settings: next })
      if (!next.enabled) setDigest(null)
    },
    [token, setDigest],
  )

  return { digest, settings, dismiss, setEnabled }
}
