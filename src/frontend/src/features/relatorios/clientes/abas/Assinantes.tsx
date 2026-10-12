import type { Assinantes as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt } from '../../comum/formato'
import { Barras, Cartao, Kpis, Pessoa, Pill, Regra, Tabela, type Tom } from '../../comum/pecas'

const SITUACAO: Record<Dados['atencao'][number]['situacao'], { rotulo: string; tom: Tom }> = {
  cobranca_atrasada: { rotulo: 'Cobrança atrasada', tom: 'ruim' },
  nao_usa: { rotulo: 'Não usa', tom: 'alerta' },
  pouco_uso: { rotulo: 'Pouco uso', tom: 'info' },
}

const TOM_FAIXA: Tom[] = ['ruim', 'alerta', 'alerta', 'destaque', 'ok']

export function Assinantes({ dados }: { dados: Dados }) {
  const { kpis } = dados

  useCsv({
    nome: 'clientes-assinantes-atencao',
    cabecalho: ['Assinante', 'Telefone', 'Plano', 'Usados no ciclo', 'Incluídos no ciclo', 'Último atendimento (dias)', 'Situação'],
    linhas: dados.atencao.map((a) => [a.nome, a.telefone, a.plano, a.usados ?? '', a.limite ?? '', a.semVirDias ?? '', SITUACAO[a.situacao].rotulo]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Assinantes ativos', valor: fmt.num(kpis.ativos, 0), detalhe: `${kpis.novos} novos e ${kpis.cancelados} cancelados no período` },
          { rotulo: 'Uso médio da cota', valor: fmt.pct(kpis.usoMedio), detalhe: 'no ciclo atual de cada um' },
          { rotulo: 'Sem usar o plano', valor: fmt.num(kpis.semUsar, 0), detalhe: 'nenhum uso no ciclo e 30+ dias sem vir', tom: kpis.semUsar ? 'alerta' : undefined },
          { rotulo: 'Cobrança atrasada', valor: fmt.num(kpis.atrasadas, 0), detalhe: `${fmt.brl(kpis.valorAtrasado)} vencidos`, tom: kpis.atrasadas ? 'ruim' : undefined },
          { rotulo: 'Permanência média', valor: kpis.permanenciaMeses == null ? '—' : `${fmt.num(kpis.permanenciaMeses)} meses`, detalhe: 'de quem já assinou' },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Uso da cota no ciclo" subtitulo="Assinantes ativos com serviços contados no plano">
          <Barras itens={dados.faixasUso.map((f, i) => ({ nome: f.faixa, valor: f.assinantes, rotulo: fmt.num(f.assinantes, 0), tom: TOM_FAIXA[i] }))} />
        </Cartao>
        <Cartao titulo="Por plano" subtitulo="Ativos, uso médio da cota e cancelados no período" corpo={false}>
          <Tabela
            cabecalho={['Plano', 'Ativos', 'Uso médio', 'Cancelados']}
            alinharDireita={[1, 2, 3]}
            vazio="Nenhum assinante ativo."
            linhas={dados.planos.map((p) => [p.nome, p.ativos, fmt.pct(p.usoMedio), p.cancelados])}
          />
        </Cartao>
      </div>

      <Cartao titulo="Atenção agora" subtitulo="Cobrança atrasada, quem não usa o plano e quem usa pouco no meio do ciclo" corpo={false}>
        <Tabela
          cabecalho={['Assinante', 'Plano', 'Uso no ciclo', 'Último atendimento', 'Situação']}
          vazio="Todos os assinantes estão em dia e usando o plano."
          linhas={dados.atencao.map((a) => [
            <Pessoa key="p" id={a.clienteId} nome={a.nome} sub={a.telefone ?? undefined} />,
            a.plano,
            a.limite ? `${a.usados ?? 0} de ${a.limite}` : '—',
            fmt.ha(a.semVirDias),
            <Pill key="s" tom={SITUACAO[a.situacao].tom}>
              {SITUACAO[a.situacao].rotulo}
            </Pill>,
          ])}
        />
      </Cartao>

      <Regra>
        Uso da cota: atendimentos pagos pelo plano no ciclo atual ÷ atendimentos incluídos (serviços ilimitados não entram na conta). Falta conta como uso,
        como na regra do plano. "Pouco uso": menos da metade da cota depois da metade do ciclo.
      </Regra>
    </div>
  )
}
