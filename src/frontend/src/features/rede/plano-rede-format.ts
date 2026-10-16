import { ApiError, mensagemErro } from '@/lib/http'

/** "2026-10-31" → "31/10/2026" (data do ciclo, já no fuso da unidade de origem; sem conversão). */
export function formatarData(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd
}

/**
 * Mensagem para mostrar no próprio formulário: a do campo validado pelo
 * servidor, quando houver; senão a tradução padrão por status (429 inclui o
 * "aguarde" vindo do backend).
 */
export function mensagemDoCampo(error: unknown, campos: string[]): string {
  if (error instanceof ApiError && error.status === 422) {
    for (const campo of campos) {
      const msg = error.errors?.[campo]?.[0]
      if (msg) return msg
    }
  }
  if (error instanceof ApiError && error.status === 429) {
    const msg = mensagemErro(error)
    return /aguarde/i.test(msg) ? msg : 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.'
  }
  return mensagemErro(error)
}
