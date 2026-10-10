import { RefreshCw } from 'lucide-react'
import { usePwa } from './context'
import { isTransactionalPath, useCurrentPath } from './route-store'

/**
 * "Nova versão disponível" — só no app instalado (no navegador a versão nova
 * entra sozinha no próximo carregamento). Nunca recarrega sozinho: a troca só
 * acontece em "Atualizar agora". Durante agendamento, PIX, cartão, checkout,
 * cadastros e edição da conta o aviso espera a pessoa sair do fluxo.
 */
export function UpdatePrompt() {
  const { novaVersao, atualizarAgora, adiarAtualizacao } = usePwa()
  const caminho = useCurrentPath()

  if (!novaVersao || isTransactionalPath(caminho)) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-3 bottom-3 z-[200] flex max-w-[calc(100%-24px)] items-center gap-3 rounded-xl border border-border bg-popover p-3 text-sm shadow-xl sm:right-4 sm:bottom-4"
    >
      <RefreshCw className="size-4 flex-none text-gold" aria-hidden />
      <span className="text-foreground">Nova versão disponível</span>
      <button
        type="button"
        onClick={atualizarAgora}
        className="rounded-lg bg-gold px-3 py-1.5 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
      >
        Atualizar agora
      </button>
      <button type="button" onClick={adiarAtualizacao} className="text-[12.5px] text-muted-foreground hover:text-foreground">
        Depois
      </button>
    </div>
  )
}
