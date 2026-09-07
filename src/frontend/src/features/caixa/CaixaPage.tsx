import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2, Wallet } from 'lucide-react'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState } from '@/components/shared/EmptyState'
import { formatBRL, initials } from '@/lib/format'
import { useComandas, useUpdateComanda, useRemoveComandaItem } from './api'
import { NovaComandaDialog } from './NovaComandaDialog'
import { AdicionarItemDialog } from './AdicionarItemDialog'
import type { Comanda, ComandaItem } from '@/types/domain'

const FORMAS = [
  { label: 'Dinheiro', val: 385, qtd: '6 pagamentos' },
  { label: 'PIX', val: 1240, qtd: '14 pagamentos' },
  { label: 'Cartão', val: 860, qtd: '9 pagamentos' },
]

/** Total da linha = preço unitário × quantidade. */
function totalLinha(i: ComandaItem): number {
  return i.valor * i.quantidade
}

function totalComanda(c: Comanda): number {
  return c.itens.reduce((sum, i) => sum + totalLinha(i), 0)
}

export function CaixaPage() {
  const { data: comandas = [] } = useComandas()
  const atualizar = useUpdateComanda()
  const removerItem = useRemoveComandaItem()
  const [selecionadaId, setSelecionadaId] = useState<string | null>(null)
  const [novaOpen, setNovaOpen] = useState(false)
  const [itemOpen, setItemOpen] = useState(false)

  const abertas = comandas.filter((c) => c.status === 'aberta')
  const selecionada = abertas.find((c) => c.id === selecionadaId) ?? abertas[0]

  const total = useMemo(() => (selecionada ? totalComanda(selecionada) : 0), [selecionada])

  function pagar(label: string) {
    if (!selecionada) return
    atualizar.mutate(
      { id: selecionada.id, patch: { status: 'fechada' } },
      {
        onSuccess: () => {
          toast.success(`Pagamento (${label}) registrado — comanda ${selecionada.numero} fechada`)
          setSelecionadaId(null)
        },
      },
    )
  }

  return (
    <div>
      <PageHeader
        title="Comandas / Caixa"
        subtitle="Comandas abertas do dia"
        actions={
          <>
            <button
              onClick={() => toast.success('Sangria de R$ 300,00 registrada')}
              className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold"
            >
              Sangria
            </button>
            <button
              onClick={() => toast.success('Conferência iniciada — caixa será fechado após confirmação')}
              className="rounded-lg border border-[#3a2626] px-3.5 py-2 text-[12.5px] text-red-soft hover:border-red"
            >
              Fechar caixa
            </button>
            <button
              onClick={() => setNovaOpen(true)}
              className="rounded-lg bg-gold px-3.5 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
            >
              + Nova comanda
            </button>
          </>
        }
      />

      <div className="mb-3.5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-green/40 bg-green/7 p-4">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11.5px] text-green-soft">
            <span className="size-1.5 rounded-full bg-green" /> Caixa aberto desde 8h02
          </div>
          <div className="text-xl font-bold">{formatBRL(FORMAS.reduce((s, f) => s + f.val, 0))}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">total do dia</div>
        </div>
        {FORMAS.map((f) => (
          <div key={f.label} className="rounded-xl border border-border bg-surface-2 p-4">
            <div className="mb-1.5 text-[11.5px] text-muted-foreground">{f.label}</div>
            <div className="text-xl font-bold">{formatBRL(f.val)}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">{f.qtd}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.5fr_1fr]">
        <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
          {!selecionada ? (
            <EmptyState
              icon={Wallet}
              title="Nenhuma comanda aberta"
              description="Abra uma comanda a partir de um atendimento ou avulsa para começar."
            />
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div>
                  <span className="text-[13.5px] font-semibold">
                    Comanda {selecionada.numero} — {selecionada.clienteNome}
                  </span>
                  {selecionada.assinante && (
                    <span className="ml-1.5 rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-bold text-gold">⭐ Assinante</span>
                  )}
                </div>
                <button
                  onClick={() => setItemOpen(true)}
                  className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[12px] font-semibold text-foreground/85 hover:border-gold hover:text-gold"
                >
                  <Plus className="size-3.5" strokeWidth={2} /> Item
                </button>
              </div>
              {selecionada.itens.length === 0 ? (
                <div className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Nenhum item lançado. Use “Item” para adicionar serviços ou produtos.
                </div>
              ) : (
                selecionada.itens.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 border-b border-[#202020] px-4 py-3.5 text-[13.5px]">
                    <div className="flex-1">
                      <div className="font-semibold">
                        {item.quantidade > 1 && <span className="text-muted-foreground">{item.quantidade}× </span>}
                        {item.nome}
                      </div>
                      {item.observacao && (
                        <div className={`mt-0.5 text-[11.5px] ${item.coberto ? 'text-gold' : 'text-muted-foreground'}`}>{item.observacao}</div>
                      )}
                    </div>
                    <div className={`font-bold ${item.coberto ? 'text-gold' : ''}`}>{formatBRL(totalLinha(item))}</div>
                    <button
                      aria-label={`Remover ${item.nome}`}
                      onClick={() => removerItem.mutate({ comandaId: selecionada.id, itemId: item.id })}
                      className="rounded-md p-1 text-muted-foreground hover:bg-red/10 hover:text-red-soft"
                    >
                      <Trash2 className="size-4" strokeWidth={1.8} />
                    </button>
                  </div>
                ))
              )}
              <div className="flex items-baseline justify-between px-4 py-3.5">
                <span className="text-[13px] text-muted-foreground">Total a pagar</span>
                <span className="text-2xl font-extrabold text-ink">{formatBRL(total)}</span>
              </div>
              <div className="flex flex-wrap gap-2 px-4 pb-4">
                <button onClick={() => pagar('PIX')} disabled={total === 0} className="min-w-22.5 flex-1 rounded-lg bg-gold py-2.5 text-[13px] font-bold text-primary-foreground hover:bg-gold-hover disabled:opacity-50">
                  PIX
                </button>
                <button onClick={() => pagar('Dinheiro')} disabled={total === 0} className="min-w-22.5 flex-1 rounded-lg border border-border py-2.5 text-[13px] text-foreground/85 hover:border-gold disabled:opacity-50">
                  Dinheiro
                </button>
                <button onClick={() => pagar('Cartão')} disabled={total === 0} className="min-w-22.5 flex-1 rounded-lg border border-border py-2.5 text-[13px] text-foreground/85 hover:border-gold disabled:opacity-50">
                  Cartão
                </button>
              </div>
            </>
          )}
        </div>

        <div className="self-start overflow-hidden rounded-xl border border-border bg-surface-1">
          <div className="border-b border-border px-4 py-3 text-[13.5px] font-semibold">Comandas abertas</div>
          {abertas.length === 0 ? (
            <div className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">Nenhuma comanda aberta.</div>
          ) : (
            abertas.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelecionadaId(c.id)}
                className={`flex w-full items-center gap-2.5 border-b border-[#202020] px-4 py-3 text-left last:border-0 hover:bg-white/5 ${
                  c.id === selecionada?.id ? 'bg-white/5' : ''
                }`}
              >
                <div className="flex size-8 flex-none items-center justify-center rounded-full bg-surface-3 text-[11px] font-bold text-gold">
                  {initials(c.clienteNome)}
                </div>
                <div className="flex-1">
                  <div className="text-[13px] font-semibold">{c.clienteNome}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {c.numero} · {c.barbeiroNome.split(' ')[0]}
                  </div>
                </div>
                <div className="text-[13px] font-bold">{formatBRL(totalComanda(c))}</div>
              </button>
            ))
          )}
        </div>
      </div>

      <NovaComandaDialog open={novaOpen} onOpenChange={setNovaOpen} />
      <AdicionarItemDialog open={itemOpen} onOpenChange={setItemOpen} comandaId={selecionada?.id ?? null} />
    </div>
  )
}
