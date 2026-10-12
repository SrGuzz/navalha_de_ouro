import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { addMonths, format, parseISO, startOfMonth, subMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { PageHeader } from '@/components/shared/PageHeader'
import { QueryError } from '@/components/shared/QueryError'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Carregando } from '@/features/relatorios/comum/GrupoDeRelatorios'
import { fmt } from '@/features/relatorios/comum/formato'
import { Barras, Cartao, Kpis, Pill, Regra, Tabela, Vazio, VariacaoPct, type Tom } from '@/features/relatorios/comum/pecas'
import { useAtualizarDespesa, useDespesas, useExcluirDespesa, useExcluirFixa, useLancarFixas, type Despesa, type DespesaFixa, type SituacaoDespesa } from './api'
import { nomeCategoria, nomeForma } from './categorias'
import { DespesaDialog } from './DespesaDialog'
import { DespesaFixaDialog } from './DespesaFixaDialog'

const SITUACAO: Record<SituacaoDespesa, { rotulo: string; tom: Tom }> = {
  paga: { rotulo: 'Paga', tom: 'ok' },
  a_pagar: { rotulo: 'A pagar', tom: 'alerta' },
  atrasada: { rotulo: 'Atrasada', tom: 'ruim' },
}

const capitalizar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const nomeDoMes = (mes: string) => capitalizar(format(parseISO(`${mes}-01`), "MMMM 'de' yyyy", { locale: ptBR }))

/**
 * Despesas da barbearia: o que foi lançado no mês e as despesas fixas, que
 * entram no mês com um clique. O lucro sai em Relatórios › Faturamento › Lucro.
 */
export function DespesasPage() {
  // O mês que vem (para lançar o aluguel antes) e os 11 anteriores.
  const meses = useMemo(() => {
    const atual = startOfMonth(new Date())
    return [addMonths(atual, 1), ...Array.from({ length: 12 }, (_, i) => subMonths(atual, i))].map((d) => format(d, 'yyyy-MM'))
  }, [])
  const [params, setParams] = useSearchParams()
  const pedido = params.get('mes')
  const mes = pedido && meses.includes(pedido) ? pedido : meses[1]
  const nome = nomeDoMes(mes)

  const consulta = useDespesas(mes)
  const atualizar = useAtualizarDespesa()
  const excluir = useExcluirDespesa()
  const excluirFixa = useExcluirFixa()
  const lancar = useLancarFixas()

  const [despesaAberta, setDespesaAberta] = useState<Despesa | 'nova' | null>(null)
  const [fixaAberta, setFixaAberta] = useState<DespesaFixa | 'nova' | null>(null)
  const [aExcluir, setAExcluir] = useState<Despesa | null>(null)
  const [fixaAExcluir, setFixaAExcluir] = useState<DespesaFixa | null>(null)

  function escolherMes(m: string) {
    setParams(
      (atual) => {
        atual.set('mes', m)
        return atual
      },
      { replace: true },
    )
  }

  function lancarFixas(ids?: string[]) {
    lancar.mutate(
      { mes, ids },
      {
        onSuccess: ({ lancadas }) =>
          toast.success(lancadas === 0 ? 'Nada novo para lançar.' : `${lancadas} ${lancadas === 1 ? 'despesa fixa lançada' : 'despesas fixas lançadas'} em ${nome}`),
      },
    )
  }

  const dados = consulta.data
  const hoje = dados?.hoje ?? format(new Date(), 'yyyy-MM-dd')
  // Nova despesa: hoje, se o mês aberto é o atual; senão, o 1º dia do mês aberto.
  const diaPadrao = hoje.startsWith(mes) ? hoje : `${mes}-01`
  const pendentes = (dados?.fixas ?? []).filter((f) => f.ativa && !f.lancadaId)

  return (
    <div>
      <PageHeader
        title="Despesas"
        subtitle="As contas da barbearia no mês. Entram no lucro em Relatórios › Faturamento."
        actions={
          <>
            <Select value={mes} onValueChange={escolherMes}>
              <SelectTrigger className="w-44" aria-label="Mês">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {meses.map((m) => (
                  <SelectItem key={m} value={m}>
                    {nomeDoMes(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={() => setDespesaAberta('nova')}>
              <Plus className="size-4" aria-hidden /> Nova despesa
            </Button>
          </>
        }
      />

      {consulta.isError ? (
        <QueryError error={consulta.error} onRetry={() => consulta.refetch()} />
      ) : !dados ? (
        <Carregando />
      ) : (
        <div className="flex flex-col gap-3.5">
          <Kpis
            itens={[
              {
                rotulo: `Total de ${nome.split(' ')[0].toLowerCase()}`,
                valor: fmt.brl(dados.totais.total),
                detalhe: dados.anterior.total ? <VariacaoPct atual={dados.totais.total} anterior={dados.anterior.total} inverter texto="vs. mês anterior" /> : `${dados.despesas.length} lançamentos`,
              },
              { rotulo: 'Pagas', valor: fmt.brl(dados.totais.pagas), detalhe: `${dados.despesas.filter((d) => d.paga).length} contas` },
              {
                rotulo: 'A pagar',
                valor: fmt.brl(dados.totais.aPagar.valor),
                detalhe: dados.totais.atrasadas.quantidade
                  ? `${dados.totais.atrasadas.quantidade} ${dados.totais.atrasadas.quantidade === 1 ? 'atrasada' : 'atrasadas'} · ${fmt.brl(dados.totais.atrasadas.valor)}`
                  : `${dados.totais.aPagar.quantidade} ${dados.totais.aPagar.quantidade === 1 ? 'conta' : 'contas'}`,
                tom: dados.totais.atrasadas.quantidade ? 'ruim' : dados.totais.aPagar.quantidade ? 'alerta' : undefined,
              },
              {
                rotulo: 'Maior gasto',
                valor: dados.totais.porCategoria[0] ? fmt.brl(dados.totais.porCategoria[0].valor) : '—',
                detalhe: dados.totais.porCategoria[0] ? nomeCategoria(dados.totais.porCategoria[0].categoria) : 'nenhuma despesa no mês',
              },
            ]}
          />

          <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Cartao
              titulo={`Lançamentos de ${nome}`}
              subtitulo="Pelo dia em que vence ou foi paga"
              corpo={false}
              acao={
                <Link to={`/admin/relatorios?grupo=faturamento&aba=lucro&mes=${mes}`} className="text-[12px] font-semibold text-ink-gold hover:underline">
                  Ver o lucro do mês →
                </Link>
              }
            >
              <Tabela
                empilhar
                cabecalho={['Dia', 'Descrição', 'Categoria', 'Valor', 'Situação', '']}
                alinharDireita={[3]}
                vazio={`Nenhuma despesa lançada em ${nome}. Lance as contas do mês para ver o lucro de verdade.`}
                linhas={dados.despesas.map((d) => [
                  fmt.dia(d.data),
                  <span key="d" className="flex flex-col">
                    <span className="font-semibold text-ink">
                      {d.descricao} {d.fixaId && <Pill tom="neutro">fixa</Pill>}
                    </span>
                    {d.observacao && <span className="text-[11.5px] text-muted-2">{d.observacao}</span>}
                  </span>,
                  nomeCategoria(d.categoria),
                  <span key="v" className="flex flex-col items-end max-md:items-start">
                    <span className="font-semibold text-ink tabular-nums">{fmt.brl(d.valor)}</span>
                    {d.forma && <span className="text-[11px] text-muted-2">{nomeForma(d.forma)}</span>}
                  </span>,
                  <Pill key="s" tom={SITUACAO[d.situacao].tom}>
                    {SITUACAO[d.situacao].rotulo}
                  </Pill>,
                  <span key="a" className="flex justify-end gap-1 max-md:justify-start">
                    {!d.paga && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={atualizar.isPending}
                        onClick={() => atualizar.mutate({ id: d.id, patch: { paga: true } }, { onSuccess: () => toast.success(`${d.descricao} marcada como paga`) })}
                      >
                        <Check className="size-3.5" aria-hidden /> Paga
                      </Button>
                    )}
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={`Editar ${d.descricao}`} onClick={() => setDespesaAberta(d)}>
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={`Excluir ${d.descricao}`} onClick={() => setAExcluir(d)}>
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </span>,
                ])}
              />
            </Cartao>

            <div className="flex flex-col gap-3.5">
              <Cartao
                titulo="Despesas fixas"
                subtitulo="O que se repete todo mês"
                corpo={false}
                acao={
                  pendentes.length > 0 && (
                    <Button type="button" size="sm" onClick={() => lancarFixas()} disabled={lancar.isPending}>
                      Lançar {pendentes.length} em {nome.split(' ')[0].toLowerCase()}
                    </Button>
                  )
                }
              >
                {dados.fixas.length === 0 ? (
                  <Vazio>Cadastre o que se repete todo mês (aluguel, internet, contador). Depois é só lançar a cada mês.</Vazio>
                ) : (
                  <ul className="divide-y divide-border/60">
                    {dados.fixas.map((f) => (
                      <li key={f.id} className={`flex items-center gap-2.5 px-4 py-2.5 ${f.ativa ? '' : 'opacity-60'}`}>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-semibold text-ink">{f.descricao}</div>
                          <div className="text-[11.5px] text-muted-2">
                            {nomeCategoria(f.categoria)} · todo dia {f.dia} · {fmt.brl(f.valor)}
                          </div>
                        </div>
                        {!f.ativa ? (
                          <Pill tom="neutro">Pausada</Pill>
                        ) : f.lancadaId ? (
                          <Pill tom="ok">Lançada</Pill>
                        ) : (
                          <Button type="button" size="sm" variant="outline" onClick={() => lancarFixas([f.id])} disabled={lancar.isPending} aria-label={`Lançar ${f.descricao} em ${nome}`}>
                            Lançar
                          </Button>
                        )}
                        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Editar a fixa ${f.descricao}`} onClick={() => setFixaAberta(f)}>
                          <Pencil className="size-3.5" aria-hidden />
                        </Button>
                        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Excluir a fixa ${f.descricao}`} onClick={() => setFixaAExcluir(f)}>
                          <Trash2 className="size-3.5" aria-hidden />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="border-t border-border/60 px-4 py-2.5">
                  <button type="button" onClick={() => setFixaAberta('nova')} className="text-[12.5px] font-semibold text-ink-gold hover:underline">
                    + Nova despesa fixa
                  </button>
                </div>
              </Cartao>

              <Cartao titulo="Por categoria" subtitulo={nome}>
                <Barras itens={dados.totais.porCategoria.map((c) => ({ nome: nomeCategoria(c.categoria), valor: c.valor, rotulo: fmt.brl(c.valor), tom: 'alerta' }))} />
              </Cartao>
            </div>
          </div>

          <Regra>
            Comissões não entram aqui: o lucro já desconta a comissão de cada atendimento. Sangrias do caixa também não: se a sangria pagou uma conta, lance a
            conta aqui. Compras de produtos para revenda entram como despesa quando você compra.
          </Regra>
        </div>
      )}

      <DespesaDialog open={despesaAberta !== null} onOpenChange={(v) => !v && setDespesaAberta(null)} despesa={despesaAberta === 'nova' ? null : despesaAberta} diaPadrao={diaPadrao} />
      <DespesaFixaDialog open={fixaAberta !== null} onOpenChange={(v) => !v && setFixaAberta(null)} fixa={fixaAberta === 'nova' ? null : fixaAberta} mes={mes} nomeMes={nome} />
      <ConfirmDialog
        open={aExcluir !== null}
        onOpenChange={(v) => !v && setAExcluir(null)}
        title="Excluir despesa?"
        description={aExcluir ? `${aExcluir.descricao} (${fmt.brl(aExcluir.valor)}) sai das despesas e do lucro de ${nome}.` : ''}
        confirmLabel="Excluir"
        pending={excluir.isPending}
        closeOnConfirm={false}
        onConfirm={() =>
          aExcluir &&
          excluir.mutate(aExcluir.id, {
            onSuccess: () => {
              toast.success('Despesa excluída')
              setAExcluir(null)
            },
          })
        }
      />
      <ConfirmDialog
        open={fixaAExcluir !== null}
        onOpenChange={(v) => !v && setFixaAExcluir(null)}
        title="Excluir a despesa fixa?"
        description="Os meses já lançados continuam nas despesas. Ela só deixa de aparecer para lançar."
        confirmLabel="Excluir"
        pending={excluirFixa.isPending}
        closeOnConfirm={false}
        onConfirm={() =>
          fixaAExcluir &&
          excluirFixa.mutate(fixaAExcluir.id, {
            onSuccess: () => {
              toast.success('Despesa fixa excluída')
              setFixaAExcluir(null)
            },
          })
        }
      />
    </div>
  )
}
