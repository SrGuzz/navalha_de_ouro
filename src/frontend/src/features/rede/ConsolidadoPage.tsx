import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Lock, TriangleAlert } from 'lucide-react'
import { EmptyState } from '@/components/shared/EmptyState'
import { PageHeader } from '@/components/shared/PageHeader'
import { QueryError } from '@/components/shared/QueryError'
import { baixarCsv } from '@/lib/csv'
import { cn } from '@/lib/utils'
import { Carregando } from '@/features/relatorios/comum/GrupoDeRelatorios'
import type { Csv } from '@/features/relatorios/comum/exportar'
import { fmt } from '@/features/relatorios/comum/formato'
import { Cartao, Kpis, Pill, Tabela } from '@/features/relatorios/comum/pecas'
import { textoDoPeriodo, useMesesRecentes } from '@/features/relatorios/comum/periodo'
import { SeletorDeMes } from '@/features/relatorios/comum/SeletorDeMes'
import { CHAVE_CONSOLIDADO, useAcessoConsolidado, useConsolidado, type Consolidado, type NumerosDoConsolidado } from './api'

const horas = (min: number) => `${fmt.num(min / 60)}h`

/** MRR e assinaturas seguem o relatório Recorrente: são a situação de hoje, não a do mês escolhido. */
const AVISO_RECORRENTE = 'MRR e assinaturas ativas são de hoje, qualquer que seja o mês escolhido.'

/**
 * O nome de cada unidade é escrito pelo dono dela: começando por = + - @ (mesmo
 * depois de espaços ou tab), o Excel o trataria como fórmula. O apóstrofo na
 * frente faz a célula ficar como texto. Só para textos; os números vão crus.
 */
function textoDoCsv(texto: string): string {
  return /^[\s]*[=+\-@]/.test(texto) || /^[\t\r]/.test(texto) ? `'${texto}` : texto
}

function csvDo(dados: Consolidado): Csv {
  const numeros = (n: NumerosDoConsolidado) => [
    n.faturamento, n.vendas, n.ticketMedio, n.minutosDisponiveis, n.minutosVendidos, n.ocupacao, n.comissoes, n.mrr, n.assinaturasAtivas,
  ]
  return {
    nome: 'rede-consolidado',
    cabecalho: [
      'Unidade', 'Fuso', 'Faturamento', 'Vendas', 'Ticket médio', 'Minutos disponíveis', 'Minutos vendidos', 'Ocupação (%)',
      'Comissões', 'MRR atual', 'Assinaturas ativas hoje',
    ],
    linhas: [
      ...dados.unidades.map((u) => [textoDoCsv(u.nome), textoDoCsv(u.timezone), ...numeros(u)]),
      // Com fusos diferentes não existe total: o CSV também fica só por unidade.
      ...(dados.total ? [['Total da rede', dados.fuso, ...numeros(dados.total)]] : []),
    ],
  }
}

/**
 * Relatório consolidado da rede, no painel da matriz: os números de cada
 * unidade lado a lado e o total, recalculado pelo servidor a partir dos
 * valores brutos. Só para o dono com acesso liberado pela AW Code.
 */
export function ConsolidadoPage() {
  const qc = useQueryClient()
  const meses = useMesesRecentes()
  const [mesKey, setMesKey] = useState(meses[0].key)
  const mes = meses.find((m) => m.key === mesKey)!

  const acesso = useAcessoConsolidado()
  const pode = acesso.data?.pode === true
  const consulta = useConsolidado(mes.de, mes.ate, pode)

  // Acesso retirado: nada dos números de antes fica guardado (outros meses inclusive).
  useEffect(() => {
    if (acesso.data?.pode === false) qc.removeQueries({ queryKey: CHAVE_CONSOLIDADO })
  }, [acesso.data?.pode, qc])

  const dados = pode && !consulta.isError ? consulta.data : undefined
  // Enquanto chegam os números do mês novo, a tela anterior fica, mas não é exportada com o nome do mês novo.
  const podeExportar = !!dados && !consulta.isPlaceholderData && dados.unidades.length > 0

  function exportar() {
    if (!dados || !podeExportar) return
    const csv = csvDo(dados)
    const arquivo = `${csv.nome}_${mes.key}.csv`
    baixarCsv(arquivo, csv.cabecalho, csv.linhas)
    toast.success(`Relatório exportado — ${arquivo}`)
  }

  let conteudo
  if (acesso.isError) {
    conteudo = <QueryError error={acesso.error} onRetry={() => acesso.refetch()} />
  } else if (acesso.isLoading || !acesso.data) {
    conteudo = <Carregando />
  } else if (!pode) {
    conteudo = (
      <EmptyState
        icon={Lock}
        title="Relatório da rede indisponível"
        description="O consolidado da rede é liberado pela AW Code para o dono da matriz. Fale com o suporte se precisar dele."
      />
    )
  } else if (consulta.isError) {
    conteudo = <QueryError error={consulta.error} onRetry={() => consulta.refetch()} />
  } else if (!dados) {
    conteudo = <Carregando />
  } else {
    conteudo = <Numeros dados={dados} atualizando={consulta.isPlaceholderData} />
  }

  return (
    <div>
      <PageHeader
        title={dados ? `Rede · ${dados.rede.nome}` : 'Rede'}
        subtitle={textoDoPeriodo(mes)}
        actions={
          pode && (
            <>
              <SeletorDeMes meses={meses} value={mesKey} onChange={setMesKey} />
              <button
                onClick={exportar}
                disabled={!podeExportar}
                className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold disabled:pointer-events-none disabled:opacity-40"
              >
                ↓ Exportar CSV
              </button>
            </>
          )
        }
      />
      {conteudo}
    </div>
  )
}

function Numeros({ dados, atualizando }: { dados: Consolidado; atualizando: boolean }) {
  const { total } = dados
  const linhas = dados.unidades.map((u) => [
    <div key="u" className="min-w-0">
      <span className="font-semibold text-ink">{u.nome}</span>
      {u.matriz && <span className="ml-2"><Pill tom="destaque">Matriz</Pill></span>}
      {!dados.fusoUnico && <div className="text-[11.5px] text-muted-2">{u.timezone}</div>}
    </div>,
    fmt.brl(u.faturamento),
    fmt.num(u.vendas, 0),
    fmt.brl(u.ticketMedio),
    // Horas visíveis (não só no title): no toque e no leitor de tela também.
    <div key="o">
      {fmt.pct(u.ocupacao)}
      <div className="text-[11px] text-muted-2">{horas(u.minutosVendidos)} de {horas(u.minutosDisponiveis)}</div>
    </div>,
    fmt.brl(u.comissoes),
    fmt.brl(u.mrr),
    fmt.num(u.assinaturasAtivas, 0),
  ])
  if (total) {
    const celulas = [
      fmt.brl(total.faturamento),
      fmt.num(total.vendas, 0),
      fmt.brl(total.ticketMedio),
      <>
        {fmt.pct(total.ocupacao)}
        <span className="block text-[11px] font-normal text-muted-2">{horas(total.minutosVendidos)} de {horas(total.minutosDisponiveis)}</span>
      </>,
      fmt.brl(total.comissoes),
      fmt.brl(total.mrr),
      fmt.num(total.assinaturasAtivas, 0),
    ]
    linhas.push([
      <strong key="t" className="text-ink">Total da rede</strong>,
      ...celulas.map((c, i) => <strong key={i} className="text-ink">{c}</strong>),
    ])
  }

  return (
    <div aria-busy={atualizando || undefined} className={cn('flex flex-col gap-3.5 transition-opacity', atualizando && 'opacity-60')}>
      {!dados.fusoUnico && (
        <div role="status" className="flex items-start gap-2.5 rounded-xl border border-amber/40 bg-amber/8 px-4 py-3 text-[13px] text-foreground/90">
          <TriangleAlert className="mt-0.5 size-4 flex-none text-amber" />
          <span>
            As unidades estão em fusos horários diferentes, então os dias de cada uma não coincidem. Por isso não há total da rede: os
            números aparecem só por unidade.
          </span>
        </div>
      )}

      {total && (
        <Kpis
          itens={[
            { rotulo: 'Faturamento da rede', valor: fmt.brl(total.faturamento), detalhe: `${fmt.num(total.vendas, 0)} vendas` },
            { rotulo: 'Ticket médio', valor: fmt.brl(total.ticketMedio) },
            {
              rotulo: 'Ocupação',
              valor: fmt.pct(total.ocupacao),
              detalhe: `${horas(total.minutosVendidos)} vendidas de ${horas(total.minutosDisponiveis)}`,
            },
            { rotulo: 'Comissões', valor: fmt.brl(total.comissoes) },
            { rotulo: 'MRR atual', valor: fmt.brl(total.mrr), detalhe: `${fmt.num(total.assinaturasAtivas, 0)} assinaturas ativas hoje` },
          ]}
        />
      )}

      <Cartao
        titulo="Por unidade"
        subtitulo={`${total ? 'O total é recalculado a partir dos valores de cada unidade (nunca a média dos percentuais). ' : ''}${AVISO_RECORRENTE}`}
        corpo={false}
      >
        <Tabela
          cabecalho={['Unidade', 'Faturamento', 'Vendas', 'Ticket médio', 'Ocupação', 'Comissões', 'MRR atual', 'Assinaturas ativas hoje']}
          alinharDireita={[1, 2, 3, 4, 5, 6, 7]}
          linhas={linhas}
          vazio="Nenhuma unidade ativa na rede."
          empilhar
        />
      </Cartao>
    </div>
  )
}
