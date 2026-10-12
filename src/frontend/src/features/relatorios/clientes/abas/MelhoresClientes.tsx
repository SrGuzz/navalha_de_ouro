import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MelhoresClientes as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt } from '../../comum/formato'
import { Barras, Cartao, Kpis, Pessoa, Regra, Tabela, Vazio } from '../../comum/pecas'

const DICA = {
  contentStyle: { background: 'var(--popover)', border: '1px solid var(--border)', color: 'var(--popover-foreground)', borderRadius: 8, fontSize: 12 },
}

export function MelhoresClientes({ dados }: { dados: Dados }) {
  const { kpis } = dados
  const curva = dados.curva.map((v, i) => ({ clientes: i * 10, faturamento: v }))
  const vinte = curva[2]?.faturamento ?? 0

  useCsv({
    nome: 'clientes-melhores',
    cabecalho: ['Posição', 'Cliente', 'Visitas no período', 'Gasto no período', 'Ticket médio', 'Última visita', 'Plano'],
    linhas: dados.ranking.map((r, i) => [i + 1, r.nome, r.visitas, r.gasto.toFixed(2).replace('.', ','), r.ticket.toFixed(2).replace('.', ','), r.ultimaVisita, r.plano]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Ticket médio', valor: fmt.brl(kpis.ticketMedio), detalhe: 'por comanda paga no período' },
          { rotulo: 'Gasto médio em 12 meses', valor: fmt.brl(kpis.gastoMedio12m), detalhe: 'por cliente atendido no último ano' },
          {
            rotulo: 'Concentração',
            valor: fmt.pct(kpis.concentracaoTop20),
            detalhe: 'do faturamento vem de 20% dos clientes',
          },
          {
            rotulo: 'Clientes VIP',
            valor: fmt.num(kpis.vipQtd, 0),
            detalhe: kpis.vipCorte != null ? `os 10% que mais gastam: ${fmt.brl(kpis.vipCorte)} ou mais em 12 meses` : 'ainda sem gasto registrado',
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Cartao titulo="Curva ABC dos clientes" subtitulo="Clientes do maior para o menor gasto em 12 meses × parte do faturamento">
          {kpis.clientesComGasto === 0 ? (
            <Vazio>Nenhum gasto registrado nas comandas e assinaturas dos últimos 12 meses.</Vazio>
          ) : (
            <>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={curva} margin={{ top: 10, right: 12, left: -14, bottom: 0 }}>
                    <CartesianGrid stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="clientes" type="number" domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted-2)', fontSize: 11 }} />
                    <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted-2)', fontSize: 11 }} />
                    <Tooltip {...DICA} formatter={(v) => [`${fmt.num(Number(v))}% do faturamento`, '']} labelFormatter={(l) => `Os ${l}% que mais gastam`} separator="" />
                    <Area type="monotone" dataKey="faturamento" stroke="var(--gold)" strokeWidth={2.2} fill="var(--gold)" fillOpacity={0.12} />
                    <ReferenceDot x={20} y={vinte} r={5} fill="var(--gold)" stroke="var(--surface-2)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <Regra>
                Os 20% que mais gastam trazem <b className="text-ink">{fmt.pct(vinte)}</b> do faturamento com clientes. Quanto mais a curva sobe no começo, mais a casa depende de poucos clientes.
              </Regra>
            </>
          )}
        </Cartao>
        <Cartao titulo="Gasto por faixa" subtitulo="Clientes com gasto nos últimos 12 meses">
          <Barras itens={dados.faixas.map((f) => ({ nome: f.faixa, valor: f.clientes, rotulo: fmt.num(f.clientes, 0) }))} />
        </Cartao>
      </div>

      <Cartao titulo="Ranking do período" subtitulo="Quem mais gastou nas comandas e na assinatura" corpo={false}>
        <Tabela
          cabecalho={['#', 'Cliente', 'Visitas', 'Gasto', 'Ticket médio', 'Última visita']}
          alinharDireita={[2, 3, 4]}
          vazio="Nenhum pagamento de cliente no período."
          linhas={dados.ranking.map((r, i) => [
            <span key="n" className="font-semibold text-muted-2 tabular-nums">
              {i + 1}
            </span>,
            <Pessoa key="p" id={r.id} nome={r.nome} sub={r.plano ?? undefined} />,
            r.visitas,
            <b key="g" className="text-ink">
              {fmt.brl(r.gasto)}
            </b>,
            fmt.brl(r.ticket),
            fmt.data(r.ultimaVisita),
          ])}
        />
      </Cartao>
    </div>
  )
}
