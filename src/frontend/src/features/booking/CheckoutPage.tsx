import { useNavigate, useParams } from 'react-router-dom'
import { usePlanos } from '@/features/catalogo/api'
import { useUpdateCliente } from '@/features/clientes/api'
import { formatBRL } from '@/lib/format'
import { EmptyState } from '@/components/shared/EmptyState'
import { useAuthStore } from '@/store/auth-store'

export function CheckoutPage() {
  const { planoId } = useParams()
  const navigate = useNavigate()
  const { data: planos = [] } = usePlanos()
  const atualizarCliente = useUpdateCliente()
  const clienteId = useAuthStore((s) => s.cliente?.id)
  const plano = planos.find((p) => p.id === planoId)

  if (!plano) return <EmptyState title="Plano não encontrado" />

  function assinar() {
    if (!clienteId) return
    atualizarCliente.mutate(
      { id: clienteId, patch: { planoId: plano!.id } },
      { onSuccess: () => navigate('/assinar/sucesso', { state: { planoId: plano!.id } }) },
    )
  }

  return (
    <div className="p-5 pb-10">
      <div className="mb-5 flex items-center gap-3">
        <button onClick={() => navigate('/')} className="flex size-8.5 items-center justify-center rounded-lg border border-border text-foreground/80">
          ←
        </button>
        <div className="text-[15px] font-bold">Assinar plano</div>
      </div>

      <div className="mb-4.5 rounded-2xl border border-gold/45 bg-gold-soft p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[15px] font-bold text-ink-gold">{plano.nome}</span>
          <span>
            <span className="text-xl font-extrabold text-ink">{formatBRL(plano.precoMensal)}</span>
            <span className="text-[11.5px] text-muted-foreground">/mês</span>
          </span>
        </div>
        <div className="mt-2 text-[12.5px] leading-loose text-foreground/85">
          {plano.servicosIncluidos.map((i) => (
            <div key={i.servicoId}>
              ✓ {i.quantidade === 'ilimitado' ? 'Ilimitado' : `${i.quantidade}×`} {i.servicoNome}
            </div>
          ))}
          {plano.beneficiosExtras && <div>✓ {plano.beneficiosExtras}</div>}
        </div>
      </div>

      <label className="mb-1.5 block text-xs font-semibold text-foreground/80">Número do cartão</label>
      <input
        defaultValue="5312 9410 7702 4481"
        className="w-full rounded-lg border border-border bg-surface-3 px-3.5 py-3 text-sm outline-none focus:border-gold"
      />
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-foreground/80">Validade</label>
          <input defaultValue="09/29" className="w-full rounded-lg border border-border bg-surface-3 px-3.5 py-3 text-sm outline-none focus:border-gold" />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-foreground/80">CVV</label>
          <input defaultValue="•••" className="w-full rounded-lg border border-border bg-surface-3 px-3.5 py-3 text-sm outline-none focus:border-gold" />
        </div>
      </div>
      <label className="mt-3 mb-1.5 block text-xs font-semibold text-foreground/80">Nome impresso no cartão</label>
      <input
        defaultValue="THIAGO M PRADO"
        className="w-full rounded-lg border border-border bg-surface-3 px-3.5 py-3 text-sm outline-none focus:border-gold"
      />

      <div className="mt-4 text-[11.5px] leading-relaxed text-muted-2">
        Cobrança recorrente de {formatBRL(plano.precoMensal)} todo dia 15. Cancele quando quiser pelo app — os benefícios
        permanecem até o fim do ciclo pago. Sem multa de cancelamento.
      </div>

      <button
        onClick={assinar}
        className="mt-4.5 w-full rounded-xl bg-gold py-3.5 text-[15px] font-bold text-primary-foreground hover:bg-gold-hover"
      >
        Assinar por {formatBRL(plano.precoMensal)}/mês
      </button>
    </div>
  )
}
