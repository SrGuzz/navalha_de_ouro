import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Panorama as Dados, RelatorioClientesId } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt } from '../../comum/formato'
import { Barras, Cartao, Kpis, Legenda, Regra, Variacao } from '../../comum/pecas'

const CORES = { recorrentes: 'var(--gold)', novos: 'var(--blue)', reativados: 'var(--green)' }
const DICA = {
  contentStyle: { background: 'var(--popover)', border: '1px solid var(--border)', color: 'var(--popover-foreground)', borderRadius: 8, fontSize: 12 },
  cursor: { fill: 'var(--highlight-soft)' },
}

export function Panorama({ dados, irPara }: { dados: Dados; irPara: (aba: RelatorioClientesId) => void }) {
  const { kpis, carteira } = dados
  const meses = dados.meses.map((m) => ({ ...m, nome: fmt.mes(m.mes), total: m.novos + m.recorrentes + m.reativados }))
  const pctDaBase = (n: number) => (carteira.total ? ` · ${fmt.pct(Math.round((n / carteira.total) * 1000) / 10)}` : '')

  useCsv({
    nome: 'clientes-panorama',
    cabecalho: ['Mês', 'Recorrentes', 'Novos', 'Reativados', 'Total'],
    linhas: meses.map((m) => [m.mes, m.recorrentes, m.novos, m.reativados, m.total]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Clientes ativos (90 dias)', valor: fmt.num(kpis.ativos90, 0), detalhe: <Variacao atual={kpis.ativos90} anterior={kpis.ativos90Anterior} /> },
          { rotulo: 'Novos no período', valor: fmt.num(kpis.novos, 0), detalhe: <Variacao atual={kpis.novos} anterior={kpis.novosAnterior} /> },
          { rotulo: 'Voltaram em até 60 dias', valor: fmt.pct(kpis.retorno60), detalhe: 'dos novos dos últimos 6 meses' },
          {
            rotulo: 'Frequência média',
            valor: kpis.frequenciaDias == null ? '—' : `${kpis.frequenciaDias} dias`,
            detalhe: 'entre uma visita e outra',
          },
          { rotulo: 'Gasto médio por cliente', valor: fmt.brl(kpis.gastoMedio), detalhe: `no período, entre os ${kpis.atendidos} atendidos` },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Cartao titulo="Clientes atendidos por mês" subtitulo="Recorrentes, novos e reativados nos últimos 6 meses">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={meses} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="nome" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted-2)', fontSize: 11 }} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted-2)', fontSize: 11 }} />
                <Tooltip {...DICA} labelFormatter={(l) => `${l} · clientes atendidos`} />
                <Bar dataKey="recorrentes" name="Recorrentes" stackId="m" fill={CORES.recorrentes} />
                <Bar dataKey="novos" name="Novos" stackId="m" fill={CORES.novos} />
                <Bar dataKey="reativados" name="Reativados" stackId="m" fill={CORES.reativados} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legenda
            itens={[
              { nome: 'Recorrentes', cor: CORES.recorrentes },
              { nome: 'Novos (1ª visita)', cor: CORES.novos },
              { nome: 'Reativados (voltaram depois de 90+ dias)', cor: CORES.reativados },
            ]}
          />
        </Cartao>

        <Cartao
          titulo="Situação da carteira"
          subtitulo={`${fmt.num(carteira.total, 0)} clientes com ao menos uma visita`}
          acao={
            carteira.emRisco > 0 && (
              <button type="button" onClick={() => irPara('chame')} className="text-[12px] font-semibold text-ink-gold hover:underline">
                Ver quem chamar →
              </button>
            )
          }
        >
          <Barras
            max={carteira.total}
            itens={[
              { nome: 'Ativos', valor: carteira.ativos, rotulo: `${carteira.ativos}${pctDaBase(carteira.ativos)}`, tom: 'ok' },
              { nome: 'Em risco', valor: carteira.emRisco, rotulo: `${carteira.emRisco}${pctDaBase(carteira.emRisco)}`, tom: 'alerta' },
              { nome: 'Inativos (90 a 180 dias)', valor: carteira.inativos, rotulo: `${carteira.inativos}${pctDaBase(carteira.inativos)}`, tom: 'neutro' },
              { nome: 'Perdidos (180+ dias)', valor: carteira.perdidos, rotulo: `${carteira.perdidos}${pctDaBase(carteira.perdidos)}`, tom: 'ruim' },
            ]}
          />
          <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
            <div className="rounded-lg bg-surface-3/70 px-3 py-2">
              <div className="text-muted-2">Gasto médio/mês · ativos</div>
              <div className="font-semibold text-ink tabular-nums">{fmt.brl(carteira.gastoMensalAtivos)}</div>
            </div>
            <div className="rounded-lg bg-surface-3/70 px-3 py-2">
              <div className="text-muted-2">Gasto médio/mês · em risco</div>
              <div className="font-semibold text-ink tabular-nums">{fmt.brl(carteira.gastoMensalEmRisco)}</div>
            </div>
          </div>
          <div className="mt-3">
            <Regra>
              Ativo: veio nos últimos 90 dias. Em risco: passou 1,5 vez o intervalo de costume sem voltar. Inativo: 90 a 180 dias
              sem vir. Perdido: mais de 180 dias.
            </Regra>
          </div>
        </Cartao>
      </div>
    </div>
  )
}
