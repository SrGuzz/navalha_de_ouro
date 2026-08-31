import { Button } from '@/components/ui/button'
import { mensagemErro } from '@/lib/http'

/**
 * Estado de ERRO de uma query (P6). Substitui o "Carregando…" infinito quando a
 * query falha — mostra uma mensagem diferenciada por tipo (403/409/422/429/5xx)
 * e um botão de tentar de novo. Nunca expõe stack trace.
 */
export function QueryError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-dashed border-red-500/40 bg-red-500/5 p-8 text-center"
    >
      <div className="text-sm text-red-400">{mensagemErro(error)}</div>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          Tentar novamente
        </Button>
      )}
    </div>
  )
}
