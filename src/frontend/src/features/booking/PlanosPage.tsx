import { useNavigate } from 'react-router-dom'
import { Crown, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/shared/EmptyState'
import { QueryError } from '@/components/shared/QueryError'
import { useAuthStore } from '@/store/auth-store'
import { PlanoCard } from './PlanoCard'
import { usePlanosDoCliente } from './usePlanosDoCliente'
import { useBarbearia } from '@/features/configuracoes/api'
import { tituloDosPlanos, useTituloDaPagina } from '@/lib/seo'

/**
 * Todos os planos de assinatura da barbearia (pública — visitante também vê;
 * assinar pede login). O plano atual do cliente vem primeiro.
 */
export function PlanosPage() {
  const navigate = useNavigate()
  const cliente = useAuthStore((s) => s.cliente)
  const { planos, isLoading, error, refetch, planoAtualId, temAssinaturaAtual, verificandoAssinatura, popularId, vendaFechada, planoDeRede, impedePlanoLocal, erroRede, refetchRede } = usePlanosDoCliente()
  const { data: barbearia } = useBarbearia()
  useTituloDaPagina(barbearia?.nome?.trim() ? tituloDosPlanos(barbearia.nome.trim()) : null)

  const ordenados = [...planos].sort((a, b) => Number(b.id === planoAtualId) - Number(a.id === planoAtualId))

  return (
    <div className={cn('p-5 pb-10 md:px-6 md:pt-8 md:pb-12', cliente && 'pb-24')}>
      <div className="mb-5 flex items-center gap-3">
        <button
          onClick={() => navigate('/')}
          aria-label="Voltar ao início"
          className="flex size-8.5 items-center justify-center rounded-lg border border-border text-foreground/80"
        >
          ←
        </button>
        <div>
          <h1 className="font-display text-[17px] text-ink">Planos de assinatura</h1>
          <p className="text-xs text-muted-foreground">Economize e garanta seu horário todo mês.</p>
        </div>
      </div>

      {erroRede && <QueryError error={erroRede} onRetry={() => refetchRede()} />}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-gold" /> Carregando planos…
        </div>
      ) : error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : ordenados.length === 0 ? (
        <EmptyState
          icon={Crown}
          title="Nenhum plano disponível"
          description={vendaFechada ? 'Esta barbearia não está vendendo planos pelo app no momento.' : 'Esta barbearia ainda não oferece planos de assinatura.'}
        />
      ) : (
        <div className="flex flex-col gap-4 pt-1 md:grid md:auto-rows-fr md:grid-cols-2 lg:grid-cols-3">
          {ordenados.map((p) => (
            <PlanoCard
              key={p.id}
              plano={p}
              atual={p.id === planoAtualId}
              popular={p.id === popularId}
              temAssinaturaAtual={temAssinaturaAtual}
              verificandoAssinatura={verificandoAssinatura}
              planoDeRede={planoDeRede}
              impedePlanoLocal={impedePlanoLocal}
            />
          ))}
        </div>
      )}

      {ordenados.length > 0 && (
        <p className="mt-5 text-center text-[11.5px] leading-relaxed text-muted-2">
          Cobrança recorrente no cartão. Cancele quando quiser pelo app — sem multa.
        </p>
      )}
    </div>
  )
}
