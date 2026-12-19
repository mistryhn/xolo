import { fetchWithRetry } from './fetchWithRetry'

const api = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

type ApiResponse<T> = { data?: T; error?: { message?: string } }

export async function postAi<T>(
  path: string,
  token: string,
  body?: unknown,
  timeout = 30000,
): Promise<T> {
  const response = await fetchWithRetry(`${api}${path}`, {
    method: 'POST',
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      authorization: `Bearer ${token}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    timeout,
    retries: 1,
  })
  const json = (await response.json().catch(() => null)) as ApiResponse<T> | null
  if (!response.ok) throw new Error(json?.error?.message ?? 'AI request failed')
  if (!json?.data) throw new Error('AI request returned no data')
  return json.data
}
