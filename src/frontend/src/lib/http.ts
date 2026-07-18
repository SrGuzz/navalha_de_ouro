// Base da API. Vazio (padrão) = caminhos relativos interceptados pelo MSW em dev.
// Defina VITE_API_URL (ex.: http://localhost:8000) para consumir o backend
// Laravel real; nesse caso o MSW é desligado (ver main.tsx).
const API_BASE = import.meta.env.VITE_API_URL ?? ''

function url(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`Erro ${res.status} em ${res.url}`)
  return (await res.json()) as T
}

export function apiGet<T>(path: string): Promise<T> {
  return fetch(url(path)).then((r) => handle<T>(r))
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return fetch(url(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => handle<T>(r))
}

export function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return fetch(url(path), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => handle<T>(r))
}

export async function apiDelete(path: string): Promise<void> {
  const res = await fetch(url(path), { method: 'DELETE' })
  if (!res.ok) throw new Error(`Erro ${res.status} em ${res.url}`)
}
