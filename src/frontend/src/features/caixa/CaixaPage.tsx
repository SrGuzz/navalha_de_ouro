import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import { Plus, Trash2, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState } from '@/components/shared/EmptyState'
import { formatBRL, initials } from '@/lib/format'
import { useComandas, useRemoveComandaItem, useCaixa, usePagarComanda } from './api'
import { NovaComandaDialog } from './NovaComandaDialog'
import { AdicionarItemDialog } from './AdicionarItemDialog'
import { PagamentoDialog } from './PagamentoDialog'
import { AbrirCaixaDialog } from './AbrirCaixaDialog'
import { MovimentoCaixaDialog } from './MovimentoCaixaDialog'
import { FecharCaixaDialog } from './FecharCaixaDialog'
import type { Comanda, ComandaItem } from '@/types/domain'

/** Total da linha = preço unitário × quantidade. */
function totalLinha(i: ComandaItem): number {
  return i.valor * i.quantidade
}

/** Não cobra o que o plano cobre nem o que já foi pago pelo site. */
function totalComanda(c: Comanda): number {
  return c.itens.reduce((sum, i) => sum + (i.coberto || i.pagoOnline ? 0 : totalLinha(i)), 0)
}

export function CaixaPage() {
  const { data: comandas = [] } = useComandas()
  const { data: caixa } = useCaixa()
  const removerItem = useRemoveComandaItem()
  const pagar = usePagarComanda()
  const [selecionadaId, setSelecionadaId] = useState<string | null>(null)

  // Vindo da busca (?comanda=id): já deixa a comanda aberta selecionada.
  const [params, setParams] = useSearchParams()
  const comandaDoLink = params.get('comanda')
  useEffect(() => {
    if (!comandaDoLink || !comandas.some((c) => c.id === comandaDoLink)) return
    setSelecionadaId(comandaDoLink)
    setParams(
      (atual) => {
        atual.delete('comanda')
        return atual
      },
      { replace: true },
    )
  }, [comandaDoLink, comandas, setParams])
  const [novaOpen, setNovaOpen] = useState(false)
  const [itemOpen, setItemOpen] = useState(false)
  const [pagamentoOpen, setPagamentoOpen] = useState(false)
  const [abrirOpen, setAbrirOpen] = useState(false)
  const [movOpen, setMovOpen] = useState(false)
  const [fecharOpen, setFecharOpen] = useState(false)

  const abertas = comandas.filter((c) => c.status === 'aberta')
  const selecionada = abertas.find((c) => c.id === selecionadaId) ?? abertas[0]
  const total = useMemo(() => (selecionada ? totalComanda(selecionada) : 0), [selecionada])

  const caixaAberto = !!caixa?.aberto
  const totais = caixa?.totais
  const abertoDesde = caixa?.abertoEm ? format(new Date(caixa.abertoEm), 'HH:mm') : null

  return (
    <div>
      <PageHeader
        title="Comandas / Caixa"
        subtitle={
          caixaAberto
            ? `Caixa aberto por ${caixa?.abertoPorNome ?? '—'}${abertoDesde ? ` · desde ${abertoDesde}` : ''}`
            : 'Caixa fechado'
        }
        actions={
          <>
            {caixaAberto ? (
              <>
                <button
                  onClick={() => setMovOpen(true)}
                  className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold"
                >
                  Sangria
                </button>
                <button
                  onClick={() => setFecharOpen(true)}
                  className="rounded-lg border border-red/30 px-3.5 py-2 text-[12.5px] text-red-soft hover:border-red"
                >
                  Fechar caixa
                </button>
              </>
            ) : (
              <button
                onClick={() => setAbrirOpen(true)}
                className="rounded-lg border border-green/40 px-3.5 py-2 text-[12.5px] font-semibold text-green-soft hover:bg-green/8"
              >
                Abrir caixa
              </button>
            )}
            <button
              onClick={() => setNovaOpen(true)}
              className="rounded-lg bg-gold px-3.5 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
            >
              + Nova comanda
            </button>
          </>
        }
      />

      {caixaAberto && totais ? (
        <div className="mb-3.5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-xl border border-green/40 bg-green/7 p-4">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11.5px] text-green-soft">
              <span className="size-1.5 rounded-full bg-green" /> Recebido hoje
            </div>
            <div className="text-xl font-bold">{formatBRL(totais.total)}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">
              esperado na gaveta: {formatBRL(caixa?.dinheiroEsperado ?? 0)}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-4">
            <div className="mb-1.5 text-[11.5px] text-muted-foreground">Dinheiro</div>
            <div className="text-xl font-bold">{formatBRL(totais.dinheiro)}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">fundo: {formatBRL(caixa?.valorInicial ?? 0)}</div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-4">
            <div className="mb-1.5 text-[11.5px] text-muted-foreground">PIX</div>
            <div className="text-xl font-bold">{formatBRL(totais.pix)}</div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-4">
            <div className="mb-1.5 text-[11.5px] text-muted-foreground">Cartão</div>
            <div className="text-xl font-bold">{formatBRL(totais.cartao)}</div>
            {totais.credito > 0 && <div className="mt-1 text-[11px] text-muted-foreground">crédito: {formatBRL(totais.credito)}</div>}
          </div>
        </div>
      ) : (
        <div className="mb-3.5 flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-surface-1 px-6 py-8 text-center">
          <div className="text-sm font-semibold text-foreground">Caixa fechado</div>
          <div className="max-w-sm text-[13px] text-muted-foreground">
            Abra o caixa com o fundo de troco para acompanhar os recebimentos do dia por forma de pagamento.
          </div>
          <button
            onClick={() => setAbrirOpen(true)}
            className="mt-1 rounded-lg bg-gold px-4 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
          >
            Abrir caixa
          </button>
        </div>
      )}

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
                  <div key={item.id} className="flex items-center gap-3 border-b border-border/60 px-4 py-3.5 text-[13.5px]">
                    <div className="flex-1">
                      <div className="font-semibold">
                        {item.quantidade > 1 && <span className="text-muted-foreground">{item.quantidade}× </span>}
                        {item.nome}
                      </div>
                      {item.observacao && (
                        <div className={`mt-0.5 text-[11.5px] ${item.coberto ? 'text-gold' : item.pagoOnline ? 'text-green-soft' : 'text-muted-foreground'}`}>{item.observacao}</div>
                      )}
                    </div>
                    {item.pagoOnline ? (
                      <div className="text-right">
                        <div className="text-[11px] font-semibold text-green-soft">Pago</div>
                        <div className="text-[12px] text-muted-foreground line-through">{formatBRL(totalLinha(item))}</div>
                      </div>
                    ) : (
                      <div className={`font-bold ${item.coberto ? 'text-gold' : ''}`}>
                        {item.coberto ? formatBRL(0) : formatBRL(totalLinha(item))}
                      </div>
                    )}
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
              <div className="px-4 pb-4">
                {total === 0 && selecionada.itens.length > 0 ? (
                  // Tudo coberto pelo plano ou pago pelo site: fecha sem cobrar.
                  <button
                    onClick={() =>
                      pagar.mutate(
                        { comandaId: selecionada.id, pagamentos: [] },
                        { onSuccess: () => toast.success(`Comanda ${selecionada.numero} fechada — nada a cobrar`) },
                      )
                    }
                    disabled={pagar.isPending}
                    className="w-full rounded-lg bg-gold py-2.5 text-[13px] font-bold text-primary-foreground hover:bg-gold-hover disabled:opacity-50"
                  >
                    Fechar comanda
                  </button>
                ) : (
                  <button
                    onClick={() => setPagamentoOpen(true)}
                    disabled={total === 0}
                    className="w-full rounded-lg bg-gold py-2.5 text-[13px] font-bold text-primary-foreground hover:bg-gold-hover disabled:opacity-50"
                  >
                    Receber pagamento
                  </button>
                )}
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
                className={`flex w-full items-center gap-2.5 border-b border-border/60 px-4 py-3 text-left last:border-0 hover:bg-highlight-soft ${
                  c.id === selecionada?.id ? 'bg-highlight-soft' : ''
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
      <PagamentoDialog open={pagamentoOpen} onOpenChange={setPagamentoOpen} comanda={selecionada ?? null} total={total} />
      <AbrirCaixaDialog open={abrirOpen} onOpenChange={setAbrirOpen} />
      <MovimentoCaixaDialog open={movOpen} onOpenChange={setMovOpen} />
      <FecharCaixaDialog open={fecharOpen} onOpenChange={setFecharOpen} dinheiroEsperado={caixa?.dinheiroEsperado ?? 0} />
    </div>
  )
}
