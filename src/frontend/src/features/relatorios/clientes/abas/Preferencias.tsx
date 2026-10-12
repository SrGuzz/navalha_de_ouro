import type { Preferencias as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { DIAS_SEMANA, fmt } from '../../comum/formato'
import { Barras, Calor, Cartao, Kpis, Pessoa, Regra, Tabela, Vazio } from '../../comum/pecas'

/** Segunda a domingo (os dados vêm de domingo a sábado). */
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0]

export function Preferencias({ dados }: { dados: Dados }) {
  const { kpis } = dados
  const dias = ORDEM_DIAS.filter((d) => dados.calor.dias[d]?.some((v) => v > 0))

  useCsv({
    nome: 'clientes-preferencias',
    cabecalho: ['Profissional', 'Clientes ativos', 'Fidelidade (%)', 'Novos no período', 'Voltaram em 60 dias (%)'],
    linhas: dados.profissionais.map((p) => [p.nome, p.clientesAtivos, p.fieis ?? '', p.novos, p.retorno60 ?? '']),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Atendimentos no período', valor: fmt.num(kpis.atendimentos, 0) },
          { rotulo: 'Fiéis ao profissional', valor: fmt.pct(kpis.fidelidadeProfissional), detalhe: 'das visitas com o profissional de costume' },
          {
            rotulo: 'Antecedência',
            valor: kpis.antecedenciaDias == null ? '—' : `${fmt.num(kpis.antecedenciaDias)} dias`,
            detalhe: kpis.mesmoDia == null ? 'entre marcar e ser atendido' : `mediana · ${fmt.pct(kpis.mesmoDia)} marcam para o mesmo dia`,
          },
          { rotulo: 'Com serviço adicional', valor: fmt.pct(kpis.comAdicional), detalhe: 'dos atendimentos (ex.: + barba)' },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Cartao titulo="Quando os clientes vêm" subtitulo="Atendimentos do período por dia e horário · quanto mais escuro, mais movimento">
          {dias.length === 0 ? (
            <Vazio />
          ) : (
            <Calor
              colunas={dados.calor.faixas}
              linhas={dias.map((d) => ({ rotulo: DIAS_SEMANA[d], valores: dados.calor.dias[d] }))}
            />
          )}
        </Cartao>
        <Cartao titulo="Serviços mais pedidos" subtitulo="Inclui os adicionais do mesmo horário">
          <Barras
            itens={dados.servicos.map((s) => ({
              nome: s.nome,
              valor: s.atendimentos,
              rotulo: fmt.num(s.atendimentos, 0),
              dica: `${s.nome}: ${s.atendimentos} no período, ${s.novos} de clientes novos`,
            }))}
          />
        </Cartao>
      </div>

      <Cartao titulo="Carteira por profissional" subtitulo="Clientes ativos que costumam ser atendidos por cada um" corpo={false}>
        <Tabela
          cabecalho={['Profissional', 'Clientes ativos', 'Fiéis a ele', 'Novos no período', 'Voltaram em 60 dias']}
          alinharDireita={[1, 2, 3, 4]}
          linhas={dados.profissionais.map((p) => [<Pessoa key="p" nome={p.nome} />, p.clientesAtivos, fmt.pct(p.fieis), p.novos, fmt.pct(p.retorno60)])}
        />
      </Cartao>

      <Regra>
        Profissional de costume: com quem o cliente mais cortou nos últimos 12 meses. "Fiéis a ele": parte das visitas desses clientes feitas com ele.
        "Voltaram em 60 dias": novos dos últimos 6 meses que tiveram a 1ª visita com ele e voltaram.
      </Regra>
    </div>
  )
}
