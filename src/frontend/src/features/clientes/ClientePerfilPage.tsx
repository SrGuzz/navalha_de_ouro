import { useNavigate, useParams } from 'react-router-dom'
import { useBarbearia } from '@/features/configuracoes/api'
import { fidelidadeDa, mostrarCartao, selosNoCartao } from '@/lib/fidelidade'
import { useCliente } from './api'
import { usePlanos } from '@/features/catalogo/api'
import { useAssinantes } from '@/features/assinaturas/api'
import { useAgendamentos } from '@/features/agenda/api'
import { formatBRL, formatDateShort, initials } from '@/lib/format'
import { EmptyState } from '@/components/shared/EmptyState'
import { ExtratoCliente } from '@/features/extrato/ExtratoPage'
import { useAuthStore } from '@/store/auth-store'

export function ClientePerfilPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: cliente, isLoading } = useCliente(id)
  const { data: planos = [] } = usePlanos()
  const { data: assinantes = [] } = useAssinantes()
  const hoje = new Date().toISOString().slice(0, 10)
  const { data: agendamentosHoje = [] } = useAgendamentos(hoje)
  // Dados financeiros: mesmos papéis do caixa (o backend aplica a mesma regra).
  const perfil = useAuthStore((s) => s.admin?.perfil)
  const veFinanceiro = perfil === 'dono' || perfil === 'gerente' || perfil === 'recepcao'
  const { data: barbearia } = useBarbearia()
  const configFidelidade = fidelidadeDa(barbearia)
  const comCartao = mostrarCartao(barbearia)

  if (isLoading) return <div className="p-6 text-muted-foreground">Carregando…</div>
  if (!cliente) return <EmptyState title="Cliente não encontrado" />

  const plano = planos.find((p) => p.id === cliente.planoId)
  const assinatura = assinantes.find((a) => a.clienteId === cliente.id)
  const historico = agendamentosHoje
    .filter((a) => a.clienteId === cliente.id)
    .map((a) => ({
      data: 'Hoje',
      item: a.servicoNome,
      cancelado: a.status === 'cancelado',
      valor: a.status === 'cancelado' ? '—' : a.assinante ? 'R$ 0,00' : a.pago ? formatBRL(65) : '—',
      tag: a.status === 'cancelado' ? 'Cancelado' : a.assinante ? 'Plano' : a.pago ? 'PIX' : 'Pendente',
    }))

  const selos = selosNoCartao(cliente.fidelidadeSelos, configFidelidade.meta)
  const fidelidade = Array.from({ length: configFidelidade.meta }, (_, i) => i < selos)

  return (
    <div>
      <button
        onClick={() => navigate('/admin/clientes')}
        className="mb-3.5 inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-gold"
      >
        ← Voltar para clientes
      </button>

      <div className="mb-4.5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex size-14.5 items-center justify-center rounded-full border-2 border-gold bg-surface-3 text-lg font-bold text-gold">
          {initials(cliente.nome)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-display text-[22px] text-ink">{cliente.nome}</span>
            {plano && (
              <span className="rounded-full border border-gold/40 bg-gold-soft px-2.5 py-1 text-[11px] font-bold text-gold">
                ⭐ Assinante — {plano.nome}
              </span>
            )}
          </div>
          <div className="mt-1 text-[12.5px] text-muted-foreground">
            {cliente.telefone} · Cliente desde {formatDateShort(new Date(cliente.clienteDesde))} · {cliente.visitas} visitas ·{' '}
            {cliente.faltas} faltas
          </div>
        </div>
        <a
          href={`https://wa.me/55${(cliente.telefone ?? '').replace(/\D/g, '')}`}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold"
        >
          WhatsApp
        </a>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <div className="mb-3 text-[13px] font-semibold">Preferências</div>
          <div className="flex flex-col gap-2 text-[12.5px]">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Máquina</span>
              <span>{cliente.preferencias?.maquina ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Estilo</span>
              <span>{cliente.preferencias?.estilo ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Barba</span>
              <span>{cliente.preferencias?.barba ?? '—'}</span>
            </div>
          </div>
        </div>

        {comCartao && (
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <div className="mb-3 flex justify-between">
            <span className="text-[13px] font-semibold">Cartão fidelidade</span>
            <span className="text-xs font-bold text-gold">{selos} / {configFidelidade.meta}</span>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {fidelidade.map((on, i) => (
              <div
                key={i}
                className={`flex aspect-square items-center justify-center rounded-full border-[1.5px] text-xs ${
                  on ? 'border-gold bg-gold-soft text-gold' : 'border-border bg-surface-3 text-muted-2'
                }`}
              >
                {on ? '✓' : ''}
              </div>
            ))}
          </div>
          <div className="mt-3 text-[11.5px] text-muted-foreground">
            {selos >= configFidelidade.meta ? (
              <>Cartão completo: <b className="text-foreground/90">1 corte grátis</b> disponível.</>
            ) : (
              <>
                Faltam <b className="text-foreground/90">{configFidelidade.meta - selos} selos</b> para 1 corte grátis.
              </>
            )}
          </div>
        </div>
        )}

        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <div className="mb-3 text-[13px] font-semibold">Assinatura e créditos</div>
          {assinatura ? (
            <div className="flex flex-col gap-2.5 text-[12.5px]">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Uso no ciclo</span>
                <span className="font-semibold">{assinatura.usoCicloLabel}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-2.5">
                <span className="text-muted-foreground">Próxima cobrança</span>
                <span>{assinatura.proximaCobranca}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Saldo de créditos</span>
                <span className="font-bold text-green-soft">{formatBRL(cliente.creditos)}</span>
              </div>
            </div>
          ) : (
            <div className="text-[12.5px] text-muted-foreground">
              Cliente não é assinante.
              <div className="mt-2">
                Saldo de créditos: <b className="text-green-soft">{formatBRL(cliente.creditos)}</b>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[1.7fr_1fr]">
        {veFinanceiro ? (
          <section aria-labelledby="extrato-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
            <h2 id="extrato-titulo" className="mb-3 text-[13px] font-semibold">Extrato financeiro</h2>
            <ExtratoCliente clienteId={cliente.id} painel />
          </section>
        ) : (
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <div className="mb-3 text-[13px] font-semibold">Atendimentos de hoje</div>
          {historico.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">Sem atendimentos registrados ainda.</div>
          ) : (
            historico.map((h, i) => (
              <div key={i} className="grid grid-cols-[80px_1.6fr_1fr_auto] gap-2.5 border-t border-[#222] px-1 py-2.5 text-[12.5px]">
                <div className="text-muted-foreground">{h.data}</div>
                <div className={`font-semibold ${h.cancelado ? 'text-muted-foreground line-through' : ''}`}>{h.item}</div>
                <div className="font-semibold">{h.valor}</div>
                <div
                  className={`rounded-full px-2 py-0.5 text-center text-[10.5px] font-semibold ${
                    h.cancelado ? 'bg-status-cancelado-bg text-status-cancelado-text' : 'bg-gold-soft text-gold'
                  }`}
                >
                  {h.tag}
                </div>
              </div>
            ))
          )}
        </div>
        )}
        <div className="self-start rounded-xl border border-border bg-surface-2 p-4">
          <div className="mb-3 text-[13px] font-semibold">Galeria de cortes</div>
          <div className="grid grid-cols-2 gap-2">
            {[45, 135, 45, 135].map((ang, i) => (
              <div
                key={i}
                className="flex aspect-square items-end rounded-lg border border-border p-2 font-mono text-[9px] text-[#5d574a]"
                style={{ background: `repeating-linear-gradient(${ang}deg,#1b1b1b 0 9px,#212121 9px 18px)` }}
              >
                [ corte ]
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
