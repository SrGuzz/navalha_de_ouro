import type { Retencao as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt } from '../../comum/formato'
import { Barras, Calor, Cartao, Kpis, Regra, Vazio } from '../../comum/pecas'

const MESES_DEPOIS = ['1 mês', '2 meses', '3 meses', '4 meses', '5 meses']

export function Retencao({ dados }: { dados: Dados }) {
  const { kpis } = dados
  const coortes = dados.coortes.filter((c) => c.novos > 0)

  useCsv({
    nome: 'clientes-retencao',
    cabecalho: ['Mês da 1ª visita', 'Novos', ...MESES_DEPOIS.map((m) => `Voltaram após ${m} (%)`)],
    linhas: dados.coortes.map((c) => [c.mes, c.novos, ...MESES_DEPOIS.map((_, i) => c.retorno[i] ?? '')]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Voltaram em 30 dias', valor: fmt.pct(kpis.retorno30), detalhe: 'dos novos dos últimos 6 meses' },
          { rotulo: 'Voltaram em 60 dias', valor: fmt.pct(kpis.retorno60), detalhe: 'dos novos dos últimos 6 meses' },
          { rotulo: 'Voltaram em 90 dias', valor: fmt.pct(kpis.retorno90), detalhe: 'dos novos dos últimos 6 meses' },
          { rotulo: 'Tempo até a 2ª visita', valor: kpis.diasAteSegunda == null ? '—' : `${kpis.diasAteSegunda} dias`, detalhe: 'mediana, novos do último ano' },
        ]}
      />

      <Cartao titulo="Retorno por mês da primeira visita" subtitulo="% dos novos de cada mês que vieram de novo nos meses seguintes · quanto mais escuro, mais voltaram">
        {coortes.length === 0 ? (
          <Vazio>Nenhum cliente novo nos últimos 6 meses.</Vazio>
        ) : (
          <>
            <Calor
              colunas={MESES_DEPOIS}
              max={100}
              formatar={(v) => `${fmt.num(v, 0)}%`}
              linhas={coortes.map((c) => ({
                rotulo: (
                  <span>
                    <b className="text-ink">{fmt.mesAno(c.mes)}</b> <span className="text-muted-2">· {c.novos} novos</span>
                  </span>
                ),
                valores: MESES_DEPOIS.map((_, i) => c.retorno[i] ?? null),
              }))}
            />
            <div className="mt-2">
              <Regra>Cada linha são os clientes que vieram pela primeira vez naquele mês. Meses que ainda não terminaram ficam em branco.</Regra>
            </div>
          </>
        )}
      </Cartao>

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Quantas vezes cada cliente veio" subtitulo="Clientes atendidos nos últimos 12 meses">
          <Barras itens={dados.frequencia.map((f) => ({ nome: f.faixa, valor: f.clientes, rotulo: fmt.num(f.clientes, 0) }))} />
        </Cartao>
        <Cartao titulo="Retorno pelo profissional da 1ª visita" subtitulo="Novos dos últimos 6 meses que voltaram em até 60 dias">
          <Barras
            max={100}
            itens={dados.porProfissional.map((p) => ({
              nome: p.nome,
              valor: p.pct ?? 0,
              rotulo: fmt.pct(p.pct),
              tom: p.pct == null ? 'neutro' : p.pct >= 60 ? 'ok' : p.pct >= 40 ? 'alerta' : 'ruim',
              dica: `${p.nome}: ${p.voltaram} de ${p.novos} novos voltaram`,
            }))}
          />
        </Cartao>
      </div>
    </div>
  )
}
