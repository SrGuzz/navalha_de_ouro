import { getAuthToken } from '@/store/auth-store'

// Base da API. Vazio (padrão) = caminhos relativos interceptados pelo MSW em dev.
// Defina VITE_API_URL (ex.: http://localhost:8000) para consumir o backend
// Laravel real; nesse caso o MSW é desligado (ver main.tsx).
const API_BASE = import.meta.env.VITE_API_URL ?? ''

function url(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path
}

/** Junta o header de autenticação (quando há sessão) aos headers informados. */
function comAuth(headers: Record<string, string> = {}): Record<string, string> {
  const token = getAuthToken()
  return token ? { ...headers, Authorization: `Bearer ${token}` } : headers
}

async function toError(res: Response): Promise<Error> {
  // Extrai a mensagem do corpo (Laravel: { message, errors }); cai para um
  // texto genérico se a resposta não tiver JSON.
  let message = `Erro ${res.status}`
  try {
    const body = (await res.json()) as { message?: string }
    if (body?.message) message = body.message
  } catch {
    // resposta sem corpo JSON
  }
  return new Error(message)
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) throw await toError(res)
  return (await res.json()) as T
}

export function apiGet<T>(path: string): Promise<T> {
  return fetch(url(path), { headers: comAuth() }).then((r) => handle<T>(r))
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return fetch(url(path), {
    method: 'POST',
    headers: comAuth({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  }).then((r) => handle<T>(r))
}

export function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return fetch(url(path), {
    method: 'PATCH',
    headers: comAuth({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  }).then((r) => handle<T>(r))
}

export async function apiDelete(path: string): Promise<void> {
  const res = await fetch(url(path), { method: 'DELETE', headers: comAuth() })
  if (!res.ok) throw await toError(res)
}
