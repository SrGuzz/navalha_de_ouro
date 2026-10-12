import type { Faltas as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { DIAS_SEMANA, fmt } from '../../comum/formato'
import { Barras, Cartao, Kpis, Pessoa, Pill, Regra, Tabela, Variacao } from '../../comum/pecas'

const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0]
const OCORRENCIA = { faltas: 'falta', cancelTardios: 'cancelou em cima da hora', remarcacoes: 'remarcou' } as const

export function Faltas({ dados }: { dados: Dados }) {
  const { kpis } = dados

  useCsv({
    nome: 'clientes-faltas-e-cancelamentos',
    cabecalho: ['Cliente', 'Telefone', 'Faltas', 'Cancelamentos em cima da hora', 'Remarcações', 'Última ocorrência', 'Data', 'Situação'],
    linhas: dados.clientes.map((c) => [
      c.nome,
      c.telefone,
      c.faltas,
      c.cancelTardios,
      c.remarcacoes,
      c.ultima ? OCORRENCIA[c.ultima.tipo] : '',
      c.ultima?.data ?? '',
      c.situacao === 'bloqueado' ? 'Bloqueado' : c.situacao === 'sinal' ? 'Sinal exigido' : 'Normal',
    ]),
  })

  const maiorTaxa = Math.max(1, ...dados.meses.map((m) => m.taxa ?? 0))

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Faltas no período', valor: fmt.num(kpis.faltas, 0), detalhe: <Variacao atual={kpis.faltas} anterior={kpis.faltasAnterior} inverter />, tom: kpis.faltas > 0 ? 'ruim' : undefined },
          { rotulo: 'Taxa de faltas', valor: fmt.pct(kpis.taxa), detalhe: 'dos agendamentos não cancelados' },
          {
            rotulo: 'Cancelamentos em cima da hora',
            valor: fmt.num(kpis.cancelTardios, 0),
            detalhe: `${kpis.cancelamentos} cancelamentos no total · prazo de ${kpis.prazoHoras}h${kpis.sinaisRetidos ? ` · ${kpis.sinaisRetidos} com sinal retido` : ''}`,
          },
          { rotulo: 'Valor dos horários perdidos', valor: fmt.brl(kpis.valorPerdido), detalhe: 'faltas e cancelamentos em cima da hora' },
          { rotulo: 'Remarcações', valor: fmt.num(kpis.remarcacoes, 0), detalhe: `${fmt.pct(kpis.remarcacoesPct)} dos agendamentos` },
          { rotulo: 'Clientes bloqueados', valor: fmt.num(kpis.bloqueados, 0), detalhe: 'não agendam pelo site' },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
        <Cartao titulo="Faltas por dia da semana" subtitulo="No período">
          <Barras itens={ORDEM_DIAS.map((d) => ({ nome: DIAS_SEMANA[d], valor: dados.porDia[d] ?? 0, rotulo: fmt.num(dados.porDia[d] ?? 0, 0), tom: 'ruim' as const }))} />
        </Cartao>
        <Cartao titulo="Taxa de faltas por mês" subtitulo="Últimos 6 meses">
          <Barras
            max={maiorTaxa}
            itens={dados.meses.map((m) => ({
              nome: fmt.mesAno(m.mes),
              valor: m.taxa ?? 0,
              rotulo: fmt.pct(m.taxa),
              tom: 'alerta' as const,
              dica: `${fmt.mesAno(m.mes)}: ${fmt.pct(m.taxa)} de ${m.agendamentos} agendamentos`,
            }))}
          />
        </Cartao>
        <Cartao titulo="Efeito do sinal" subtitulo="Taxa de faltas por grupo no período" corpo={false}>
          <Tabela cabecalho={['Grupo', 'Agend.', 'Faltas']} alinharDireita={[1, 2]} linhas={dados.sinal.map((s) => [s.grupo, s.agendamentos, fmt.pct(s.taxa)])} />
        </Cartao>
      </div>

      <Cartao titulo="Clientes com mais ocorrências" subtitulo="Últimos 90 dias · clique no nome para bloquear, desbloquear ou corrigir uma falta" corpo={false}>
        <Tabela
          cabecalho={['Cliente', 'Faltas', 'Em cima da hora', 'Remarcações', 'Última ocorrência', 'Situação']}
          alinharDireita={[1, 2, 3]}
          vazio="Nenhuma falta, cancelamento em cima da hora ou remarcação nos últimos 90 dias."
          linhas={dados.clientes.map((c) => [
            <Pessoa key="p" id={c.id} nome={c.nome} sub={c.telefone ?? undefined} />,
            c.faltas,
            c.cancelTardios,
            c.remarcacoes,
            c.ultima ? `${OCORRENCIA[c.ultima.tipo]} · ${fmt.dia(c.ultima.data)}` : '—',
            c.situacao === 'bloqueado' ? <Pill key="s" tom="ruim">Bloqueado</Pill> : c.situacao === 'sinal' ? <Pill key="s" tom="alerta">Sinal exigido</Pill> : <Pill key="s">Normal</Pill>,
          ])}
        />
      </Cartao>

      <Regra>
        Em cima da hora: cancelado depois do prazo das Regras de agendamento ({kpis.prazoHoras}h antes). PIX que expirou sem pagamento não conta como
        cancelamento. Faltas são os horários marcados como "Não compareceu" na agenda.
      </Regra>
    </div>
  )
}
