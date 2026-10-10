import { formatBRL } from '@/lib/format'
import type { Servico } from '@/types/domain'

/** Linha de um serviço na vitrine (home e página de serviços). */
export function ServicoItem({ servico, onEscolher }: { servico: Servico; onEscolher: (id: string) => void }) {
  return (
    <button
      onClick={() => onEscolher(servico.id)}
      className="flex items-center gap-3 rounded-xl border border-border bg-surface-2 p-3.5 text-left hover:border-line-strong"
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">
          {servico.nome}{' '}
          {servico.tipo === 'combo' && (
            <span className="rounded-full bg-gold-soft px-1.5 py-0.5 text-[10px] font-semibold text-gold">COMBO</span>
          )}
        </div>
        <div className="mt-0.5 text-[11.5px] text-muted-foreground">{servico.duracaoMin} min</div>
      </div>
      <div className="flex-none text-sm font-bold text-ink-gold">{formatBRL(servico.preco)}</div>
      <div className="text-muted-2">›</div>
    </button>
  )
}
