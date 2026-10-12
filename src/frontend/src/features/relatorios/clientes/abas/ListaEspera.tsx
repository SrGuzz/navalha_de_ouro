import type { ListaDeEspera as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { DIAS_SEMANA, fmt } from '../../comum/formato'
import { Barras, Cartao, Kpis, Pessoa, Pill, Regra, Tabela } from '../../comum/pecas'

const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0]

export function ListaEspera({ dados }: { dados: Dados }) {
  const { kpis } = dados

  useCsv({
    nome: 'clientes-lista-de-espera',
    cabecalho: ['Dia pedido', 'Cliente', 'Telefone', 'Período', 'Serviço', 'Profissional', 'Situação'],
    linhas: dados.pendentes.map((p) => [p.data, p.cliente, p.telefone, p.periodo, p.servico, p.profissional ?? 'Qualquer', p.status === 'avisado' ? 'Avisado de vaga' : 'Aguardando']),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Pedidos no período', valor: fmt.num(kpis.pedidos, 0), detalhe: 'para dias do período' },
          { rotulo: 'Viraram agendamento', valor: fmt.pct(kpis.pctAtendidos), detalhe: `${kpis.atendidos} pedidos atendidos` },
          { rotulo: 'Avisos de vaga', valor: fmt.num(kpis.avisados, 0), detalhe: 'pedidos que receberam e-mail de vaga' },
          { rotulo: 'Ficaram sem horário', valor: fmt.num(kpis.semHorario, 0), detalhe: 'o dia passou sem encaixe', tom: kpis.semHorario ? 'alerta' : undefined },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
        <Cartao titulo="Dias mais pedidos" subtitulo="Pedidos por dia da semana">
          <Barras itens={ORDEM_DIAS.map((d) => ({ nome: DIAS_SEMANA[d], valor: dados.porDia[d] ?? 0, rotulo: fmt.num(dados.porDia[d] ?? 0, 0) }))} />
        </Cartao>
        <Cartao titulo="Período do dia" subtitulo="Quando o cliente queria vir">
          <Barras itens={dados.porPeriodo.map((p) => ({ nome: p.nome, valor: p.pedidos, rotulo: fmt.num(p.pedidos, 0), tom: 'info' as const }))} />
        </Cartao>
        <Cartao titulo="Profissional pedido" subtitulo="Com quem queriam o horário">
          <Barras itens={dados.porProfissional.map((p) => ({ nome: p.nome, valor: p.pedidos, rotulo: fmt.num(p.pedidos, 0) }))} />
        </Cartao>
      </div>

      <Cartao titulo="Esperando vaga" subtitulo="Pedidos de hoje em diante · encaixe pela agenda" corpo={false}>
        <Tabela
          cabecalho={['Dia', 'Cliente', 'Período', 'Serviço', 'Profissional', 'Situação']}
          vazio="Ninguém na lista de espera."
          linhas={dados.pendentes.map((p) => [
            <b key="d" className="text-ink">
              {fmt.dia(p.data)}
            </b>,
            <Pessoa key="p" id={p.clienteId} nome={p.cliente} sub={p.telefone ?? undefined} />,
            p.periodo,
            p.servico ?? 'Qualquer',
            p.profissional ?? 'Qualquer',
            p.status === 'avisado' ? <Pill key="s" tom="info">Avisado de vaga</Pill> : <Pill key="s">Aguardando</Pill>,
          ])}
        />
      </Cartao>

      <Regra>Dias muito pedidos e pedidos que ficaram sem horário mostram onde vale abrir mais horários ou um encaixe.</Regra>
    </div>
  )
}
