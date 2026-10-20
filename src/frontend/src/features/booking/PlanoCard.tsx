import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { formatBRL } from '@/lib/format'
import type { PlanoAssinatura } from '@/types/domain'
import { ProfessionalRuleSummary } from '@/features/assinaturas/ProfessionalRuleSummary'

interface PlanoCardProps {
  plano: PlanoAssinatura
  atual: boolean
  popular: boolean
  temAssinaturaAtual: boolean
  verificandoAssinatura: boolean
  /** Plano de outra unidade da rede já vinculado: não dá para assinar aqui junto. */
  planoDeRede?: { planoNome: string; origemNome: string } | null
  impedePlanoLocal?: boolean
}

/** Card de um plano na vitrine do cliente (home e página de planos). */
export function PlanoCard({ plano, atual, popular, temAssinaturaAtual, verificandoAssinatura, planoDeRede, impedePlanoLocal }: PlanoCardProps) {
  const navigate = useNavigate()
  const bloqueadoPorRede = !atual && impedePlanoLocal === true

  return (
    <div
      className={cn(
        'relative flex h-full flex-col rounded-xl border p-4',
        atual || popular ? 'border-gold/50 bg-gold-soft' : 'border-border bg-surface-2',
      )}
    >
      {(atual || popular) && (
        <div className="absolute -top-2.5 right-3.5 rounded-full bg-gold px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-primary-foreground">
          {atual ? 'SEU PLANO ATUAL' : 'MAIS POPULAR'}
        </div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="text-sm font-bold text-ink-gold">{plano.nome}</div>
        <div className="ml-auto flex-none">
          <span className="text-lg font-bold text-ink">{formatBRL(plano.precoMensal)}</span>
          <span className="text-[11.5px] text-muted-foreground">/mês</span>
        </div>
      </div>
      <ul className="mt-2.5 mb-3 flex-1 space-y-0.5 text-[12.5px] leading-relaxed text-foreground/80">
        {plano.servicosIncluidos.map((item) => (
          <li key={item.servicoId}>
            <span className="text-gold">✓</span> {item.quantidade === 'ilimitado' ? 'Ilimitado' : `${item.quantidade}×`}{' '}
            {item.servicoNome}
            <span className="text-xs text-muted-foreground"> por ciclo</span>
            {item.professionalRule && item.professionalRule.mode !== 'any' && <ProfessionalRuleSummary rule={item.professionalRule} />}
          </li>
        ))}
        {plano.beneficiosExtras && (
          <li>
            <span className="text-gold">✓</span> {plano.beneficiosExtras}
          </li>
        )}
      </ul>
      <button
        onClick={() => navigate(atual ? '/conta/assinaturas' : `/assinar/${plano.id}`)}
        disabled={verificandoAssinatura || bloqueadoPorRede}
        title={bloqueadoPorRede ? `Você já usa o ${planoDeRede?.planoNome} da unidade ${planoDeRede?.origemNome}.` : undefined}
        aria-current={atual ? 'true' : undefined}
        className={cn(
          'mt-auto w-full rounded-lg py-2 text-sm font-semibold disabled:opacity-60',
          verificandoAssinatura && 'disabled:cursor-wait',
          atual
            ? 'border border-gold/50 bg-gold/10 text-gold hover:bg-gold/15'
            : popular
              ? 'bg-gold text-primary-foreground hover:bg-gold-hover'
              : 'border border-line-strong text-foreground/85 hover:border-gold hover:text-gold',
        )}
      >
        {atual
          ? '✓ Plano atual'
          : verificandoAssinatura
            ? 'Verificando assinatura…'
            : bloqueadoPorRede
              ? 'Indisponível com plano da rede'
            : temAssinaturaAtual
              ? 'Trocar para este plano'
              : 'Assinar'}
      </button>
    </div>
  )
}
