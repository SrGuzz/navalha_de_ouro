import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { nomeCategoria } from '@/features/despesas/categorias'
import { cn } from '@/lib/utils'
import { useCsv } from '../comum/exportar'
import { DIAS_SEMANA, fmt } from '../comum/formato'
import { Calendario } from '../comum/graficos'
import { CORES_SERIES, DICA, EIXO, milhares } from '../comum/eixos'
import { Barras, Cartao, Kpis, Legenda, Pill, Regra, Tabela, Vazio, VariacaoPct } from '../comum/pecas'
import type { Caixa as DadosCaixa, Diario as DadosDiario, Formas as DadosFormas, Itens as DadosItens, Lucro as DadosLucro, OrigemRecebimento, Receber as DadosReceber, Resumo as DadosResumo } from './tipos'

const ORIGEM: Record<OrigemRecebimento, string> = { balcao: 'Comanda (balcão)', site: 'Pelo site', mensalidade: 'Mensalidade' }
const FORMA: Record<string, string> = { pix: 'PIX', cartao: 'Cartão', dinheiro: 'Dinheiro', credito: 'Crédito do cliente', boleto: 'Boleto' }
const pctDe = (parte: number, todo: number) => (todo ? Math.round((parte / todo) * 1000) / 10 : null)
const brl0 = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }))

/* ================================================================== resumo */

export function Resumo({ dados }: { dados: DadosResumo }) {
  const { kpis, anterior } = dados
  const servicos = kpis.servicosBalcao + kpis.servicosSite
  const meses = dados.meses.map((m) => ({ nome: fmt.mes(m.mes), servicos: m.servicosBalcao + m.servicosSite, produtos: m.produtos, mensalidades: m.mensalidades }))
  const origens: { nome: string; atual: number; anterior: number; destaque?: boolean }[] = [
    { nome: 'Serviços pagos no balcão', atual: kpis.servicosBalcao, anterior: anterior.servicosBalcao },
    { nome: 'Serviços pagos pelo site', atual: kpis.servicosSite, anterior: anterior.servicosSite },
    { nome: 'Produtos', atual: kpis.produtos, anterior: anterior.produtos },
    { nome: 'Mensalidades dos planos', atual: kpis.mensalidades, anterior: anterior.mensalidades },
  ]

  useCsv({
    nome: 'faturamento-resumo',
    cabecalho: ['Mês', 'Serviços no balcão', 'Serviços pelo site', 'Produtos', 'Mensalidades', 'Estornos', 'Receita'],
    linhas: dados.meses.map((m) => [m.mes, m.servicosBalcao, m.servicosSite, m.produtos, m.mensalidades, m.estornos, m.receita]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Receita do período', valor: fmt.brl(kpis.receita), detalhe: <VariacaoPct atual={kpis.receita} anterior={anterior.receita} /> },
          { rotulo: 'Serviços', valor: fmt.brl(servicos), detalhe: kpis.servicosSite > 0 ? `${fmt.brl(kpis.servicosSite)} pelo site` : 'pagos no balcão' },
          { rotulo: 'Produtos', valor: fmt.brl(kpis.produtos), detalhe: `${fmt.pct(pctDe(kpis.produtos, kpis.receita))} da receita` },
          { rotulo: 'Mensalidades', valor: fmt.brl(kpis.mensalidades), detalhe: 'dos planos de assinatura' },
          { rotulo: 'Ticket médio', valor: fmt.brl(kpis.ticketMedio), detalhe: `em ${fmt.num(kpis.vendas, 0)} ${kpis.vendas === 1 ? 'venda' : 'vendas'}` },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Cartao titulo="Receita por mês" subtitulo="Serviços, produtos e mensalidades nos últimos 6 meses, antes dos estornos">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={meses} margin={{ top: 8, right: 4, left: -6, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="nome" {...EIXO} />
                <YAxis {...EIXO} tickFormatter={(v: number) => milhares(v)} width={56} />
                <Tooltip {...DICA} formatter={(v) => fmt.brl(Number(v))} />
                <Bar dataKey="servicos" name="Serviços" stackId="r" fill={CORES_SERIES[0]} />
                <Bar dataKey="produtos" name="Produtos" stackId="r" fill={CORES_SERIES[1]} />
                <Bar dataKey="mensalidades" name="Mensalidades" stackId="r" fill={CORES_SERIES[2]} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legenda itens={[{ nome: 'Serviços', cor: CORES_SERIES[0] }, { nome: 'Produtos', cor: CORES_SERIES[1] }, { nome: 'Mensalidades', cor: CORES_SERIES[2] }]} />
        </Cartao>

        <Cartao titulo="De onde veio" subtitulo="Comparado com o período anterior" corpo={false}>
          <Tabela
            cabecalho={['Origem', 'Valor', '% do período', 'Variação']}
            alinharDireita={[1, 2, 3]}
            linhas={[
              ...origens.map((o) => [o.nome, fmt.brl(o.atual), fmt.pct(pctDe(o.atual, kpis.receita + kpis.estornos)), <VariacaoPct key="v" atual={o.atual} anterior={o.anterior} texto="" />]),
              ['Estornos', kpis.estornos ? `− ${fmt.brl(kpis.estornos)}` : fmt.brl(0), '', ''],
              [<b key="t">Receita</b>, <b key="v">{fmt.brl(kpis.receita)}</b>, '', <VariacaoPct key="p" atual={kpis.receita} anterior={anterior.receita} texto="" />],
            ]}
          />
          <div className="px-4 py-3">
            <Regra>
              Receita = o que entrou no balcão, pelo site e nas mensalidades, menos os estornos. Quando a comanda tem serviço e produto, o
              pagamento se divide na proporção dos itens. Serviço já pago pelo site não é cobrado de novo na comanda.
            </Regra>
          </div>
        </Cartao>
      </div>
    </div>
  )
}

/* ==================================================================== lucro */

function Aviso({ tom, children }: { tom: 'info' | 'alerta'; children: ReactNode }) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-[12.5px]',
        tom === 'alerta' ? 'border-amber/40 bg-amber/10 text-foreground/90' : 'border-gold/40 bg-gold/5 text-foreground/85',
      )}
    >
      {children}
    </div>
  )
}

export function Lucro({ dados }: { dados: DadosLucro }) {
  const { kpis, receita } = dados
  const pctDaReceita = (v: number) => fmt.pct(pctDe(v, kpis.receita))
  const meses = dados.meses.map((m) => ({ nome: fmt.mes(m.mes), receita: m.receita, custos: Math.round((m.comissoes + m.despesas) * 100) / 100 }))
  const mesDoPeriodo = dados.periodo.de.slice(0, 7)
  const negativo = kpis.lucro < 0
  const linha = (rotulo: ReactNode, valor: number, opcoes: { sinal?: '−' | ''; forte?: boolean; recuo?: boolean; tom?: string } = {}) => [
    <span key="r" className={cn(opcoes.recuo && 'pl-4 text-muted-foreground', opcoes.forte && 'font-semibold text-ink')}>
      {rotulo}
    </span>,
    <span key="v" className={cn('tabular-nums', opcoes.forte && 'font-semibold', opcoes.tom)}>
      {opcoes.sinal && valor ? `${opcoes.sinal} ` : ''}
      {fmt.brl(valor)}
    </span>,
    <span key="p" className="text-muted-2">
      {kpis.receita ? pctDaReceita(valor) : ''}
    </span>,
  ]

  useCsv({
    nome: 'faturamento-lucro',
    cabecalho: ['Mês', 'Receita', 'Comissões', 'Despesas', 'Lucro', 'Margem (%)'],
    linhas: dados.meses.map((m) => [m.mes, m.receita, m.comissoes, m.despesas, m.lucro, m.margem]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      {dados.semDespesas && (
        <Aviso tom="info">
          <span>Nenhuma despesa lançada ainda: o lucro abaixo só desconta as comissões. Lance o aluguel, as contas e as compras para ver o lucro de verdade.</span>
          <Link to={`/admin/despesas?mes=${mesDoPeriodo}`} className="font-semibold text-ink-gold hover:underline">
            Lançar despesas →
          </Link>
        </Aviso>
      )}
      {!dados.semDespesas && dados.fixasPendentes.quantidade > 0 && (
        <Aviso tom="alerta">
          <span>
            {dados.fixasPendentes.quantidade} {dados.fixasPendentes.quantidade === 1 ? 'despesa fixa ainda não foi lançada' : 'despesas fixas ainda não foram lançadas'} neste
            mês ({fmt.brl(dados.fixasPendentes.valor)}). {dados.fixasPendentes.quantidade === 1 ? 'Sem ela' : 'Sem elas'}, o lucro aparece maior do que será.
          </span>
          <Link to={`/admin/despesas?mes=${dados.fixasPendentes.mes ?? mesDoPeriodo}`} className="font-semibold text-ink-gold hover:underline">
            Lançar em Despesas →
          </Link>
        </Aviso>
      )}

      <Kpis
        itens={[
          {
            rotulo: 'Lucro do período',
            valor: fmt.brl(kpis.lucro),
            detalhe: <VariacaoPct atual={kpis.lucro} anterior={kpis.lucroAnterior} />,
            tom: negativo ? 'ruim' : 'ok',
          },
          { rotulo: 'Margem', valor: fmt.pct(kpis.margem), detalhe: 'do que entrou, ficou com a barbearia' },
          { rotulo: 'Receita', valor: fmt.brl(kpis.receita), detalhe: <VariacaoPct atual={kpis.receita} anterior={kpis.receitaAnterior} /> },
          { rotulo: 'Comissões', valor: fmt.brl(kpis.comissoes), detalhe: `${pctDaReceita(kpis.comissoes)} da receita` },
          {
            rotulo: 'Despesas',
            valor: fmt.brl(kpis.despesas),
            detalhe: dados.depois.quantidade ? `+ ${fmt.brl(dados.depois.valor)} a vencer até o fim do mês` : `${pctDaReceita(kpis.despesas)} da receita`,
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Cartao titulo="De onde veio e para onde foi" subtitulo="Receita menos comissões e despesas" corpo={false}>
          <Tabela
            cabecalho={['', 'Valor', '% da receita']}
            alinharDireita={[1, 2]}
            linhas={[
              linha('Receita', kpis.receita, { forte: true }),
              linha('Serviços no balcão', receita.servicosBalcao, { recuo: true }),
              ...(receita.servicosSite ? [linha('Serviços pagos pelo site', receita.servicosSite, { recuo: true })] : []),
              ...(receita.produtos ? [linha('Produtos', receita.produtos, { recuo: true })] : []),
              ...(receita.mensalidades ? [linha('Mensalidades dos planos', receita.mensalidades, { recuo: true })] : []),
              ...(receita.estornos ? [linha('Estornos', receita.estornos, { recuo: true, sinal: '−' })] : []),
              linha('Comissões da equipe', kpis.comissoes, { forte: true, sinal: '−' }),
              linha('Despesas', kpis.despesas, { forte: true, sinal: '−' }),
              ...dados.despesas.map((d) => linha(nomeCategoria(d.categoria), d.valor, { recuo: true, sinal: '−' })),
              linha('Lucro', kpis.lucro, { forte: true, tom: negativo ? 'text-red-soft' : 'text-green-soft' }),
            ]}
          />
        </Cartao>

        <div className="flex flex-col gap-3.5">
          <Cartao titulo="Receita e custos por mês" subtitulo="Custos = comissões + despesas lançadas, nos últimos 6 meses">
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={meses} margin={{ top: 8, right: 4, left: -6, bottom: 0 }} barCategoryGap="24%" barGap={2}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="nome" {...EIXO} />
                  <YAxis {...EIXO} tickFormatter={(v: number) => milhares(v)} width={56} />
                  <Tooltip {...DICA} formatter={(v) => fmt.brl(Number(v))} />
                  <Bar dataKey="receita" name="Receita" fill={CORES_SERIES[0]} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="custos" name="Comissões + despesas" fill={CORES_SERIES[1]} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <Legenda itens={[{ nome: 'Receita', cor: CORES_SERIES[0] }, { nome: 'Comissões + despesas', cor: CORES_SERIES[1] }]} />
          </Cartao>
          <Cartao titulo="Despesas por categoria" subtitulo="No período">
            <Barras itens={dados.despesas.map((d) => ({ nome: nomeCategoria(d.categoria), valor: d.valor, rotulo: fmt.brl(d.valor), tom: 'alerta' }))} />
          </Cartao>
        </div>
      </div>

      <Cartao titulo="Mês a mês" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Mês', 'Receita', 'Comissões', 'Despesas', 'Lucro', 'Margem']}
          alinharDireita={[1, 2, 3, 4, 5]}
          linhas={[...dados.meses].reverse().map((m) => [
            fmt.mesAno(m.mes),
            fmt.brl(m.receita),
            fmt.brl(m.comissoes),
            fmt.brl(m.despesas),
            <b key="l" className={m.lucro < 0 ? 'text-red-soft' : 'text-ink'}>
              {fmt.brl(m.lucro)}
            </b>,
            fmt.pct(m.margem),
          ])}
        />
      </Cartao>
      <Regra>
        Lucro = receita (balcão, site e mensalidades, menos estornos) − comissões dos atendimentos concluídos − despesas lançadas em Despesas. Com o mês em
        andamento, tudo vai até hoje. Compras de produtos entram quando você lança a despesa; as taxas da maquininha só entram se forem lançadas (categoria
        Taxas de cartão e banco).
      </Regra>
    </div>
  )
}

/* =================================================================== diário */

export function Diario({ dados }: { dados: DadosDiario }) {
  const { kpis } = dados
  const dia = (d: string) => format(parseISO(d), 'dd/MM')
  const nomeDia = (d: { dia: string; semana: number }) => `${DIAS_SEMANA[d.semana].slice(0, 3).toLowerCase()} ${dia(d.dia)}`
  let somaAtual = 0
  let somaAnterior = 0
  const tamanho = Math.max(dados.dias.length, dados.anterior.length)
  const acumulado = Array.from({ length: tamanho }, (_, i) => {
    const atual = dados.dias[i]
    const ant = dados.anterior[i]
    if (atual && atual.valor != null) somaAtual += atual.valor
    if (ant) somaAnterior += ant.valor
    return { d: i + 1, atual: atual && atual.valor != null ? Math.round(somaAtual * 100) / 100 : null, anterior: ant ? Math.round(somaAnterior * 100) / 100 : null }
  })
  const porSemana = [...dados.porSemana].sort((a, b) => ((a.semana + 6) % 7) - ((b.semana + 6) % 7))

  useCsv({
    nome: 'faturamento-dia-a-dia',
    cabecalho: ['Dia', 'Dia da semana', 'Aberto', 'Receita'],
    linhas: dados.dias.map((d) => [d.dia, DIAS_SEMANA[d.semana], d.aberto ? 'sim' : 'não', d.valor ?? '']),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Média por dia aberto', valor: fmt.brl(kpis.mediaDiaAberto), detalhe: `${kpis.diasAbertos} ${kpis.diasAbertos === 1 ? 'dia aberto' : 'dias abertos'}` },
          { rotulo: 'Melhor dia', valor: fmt.brl(kpis.melhor?.valor), detalhe: kpis.melhor ? nomeDia(kpis.melhor) : '—' },
          { rotulo: 'Dia mais fraco', valor: fmt.brl(kpis.pior?.valor), detalhe: kpis.pior ? nomeDia(kpis.pior) : '—' },
          kpis.projecao != null
            ? { rotulo: 'Projeção do período', valor: fmt.brl(kpis.projecao), detalhe: 'no ritmo dos dias abertos até hoje', tom: 'destaque' as const }
            : { rotulo: 'Total do período', valor: fmt.brl(kpis.total), detalhe: 'já descontados os estornos' },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
        <Cartao titulo="Acumulado no período" subtitulo="Este período contra o anterior, dia a dia">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={acumulado} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="d" {...EIXO} interval="preserveStartEnd" />
                <YAxis {...EIXO} tickFormatter={(v: number) => milhares(v)} width={56} />
                <Tooltip {...DICA} labelFormatter={(l) => `Dia ${l}`} formatter={(v) => fmt.brl(Number(v))} />
                <Line type="monotone" dataKey="anterior" name="Período anterior" stroke="var(--muted-2)" strokeDasharray="5 4" strokeWidth={2} dot={false} connectNulls />
                <Line type="monotone" dataKey="atual" name="Este período" stroke="var(--gold)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <Legenda itens={[{ nome: 'Este período', cor: 'var(--gold)' }, { nome: 'Período anterior (tracejado)', cor: 'var(--muted-2)' }]} />
        </Cartao>

        <Cartao titulo="Calendário" subtitulo="Receita de cada dia; mais escuro, mais receita">
          <Calendario dias={dados.dias} formatar={milhares} dica={(d, v) => `${dia(d)}: ${v == null ? 'ainda não chegou' : fmt.brl(v)}`} />
        </Cartao>
      </div>

      <Cartao titulo="Por dia da semana" subtitulo="Soma do período e a média de cada dia">
        <Barras
          itens={porSemana.map((s) => ({
            nome: DIAS_SEMANA[s.semana],
            valor: s.valor,
            rotulo: `${fmt.brl(s.valor)} · média ${fmt.brl(s.dias ? s.valor / s.dias : 0)}`,
          }))}
        />
      </Cartao>
    </div>
  )
}

/* ==================================================== serviços e produtos */

export function Itens({ dados }: { dados: DadosItens }) {
  const somaServicos = dados.servicos.reduce((s, i) => s + i.receita, 0)
  const somaProdutos = dados.produtos.reduce((s, i) => s + i.receita, 0)
  const qtd = (l: { quantidade: number }[]) => l.reduce((s, i) => s + i.quantidade, 0)

  useCsv({
    nome: 'faturamento-servicos-e-produtos',
    cabecalho: ['Tipo', 'Item', 'Quantidade', 'Receita'],
    linhas: [...dados.servicos.map((s) => ['Serviço', s.nome, s.quantidade, s.receita]), ...dados.produtos.map((p) => ['Produto', p.nome, p.quantidade, p.receita])],
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Serviços pagos', valor: fmt.num(qtd(dados.servicos), 0), detalhe: fmt.brl(somaServicos) },
          { rotulo: 'Produtos vendidos', valor: fmt.num(qtd(dados.produtos), 0), detalhe: fmt.brl(somaProdutos) },
          { rotulo: 'Cobertos pelo plano', valor: fmt.num(dados.cobertos.quantidade, 0), detalhe: `${fmt.brl(dados.cobertos.valor)} a preço de tabela` },
          { rotulo: 'Horários com adicional', valor: fmt.pct(dados.comAdicional), detalhe: 'mais de um serviço no mesmo horário' },
        ]}
      />
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Serviços por receita" subtitulo="Pagos no balcão e pelo site">
          <Barras itens={dados.servicos.slice(0, 8).map((s) => ({ nome: s.nome, valor: s.receita, rotulo: fmt.brl(s.receita), dica: `${s.nome}: ${s.quantidade}× · ${fmt.brl(s.receita)}` }))} />
        </Cartao>
        <Cartao titulo="Produtos por receita" subtitulo="Vendidos nas comandas">
          <Barras itens={dados.produtos.slice(0, 8).map((p) => ({ nome: p.nome, valor: p.receita, rotulo: fmt.brl(p.receita), tom: 'info', dica: `${p.nome}: ${p.quantidade} un · ${fmt.brl(p.receita)}` }))} />
        </Cartao>
      </div>
      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Cartao titulo="Todos os serviços" corpo={false}>
          <Tabela
            cabecalho={['Serviço', 'Qtd', 'Preço médio', 'Receita', '% dos serviços']}
            alinharDireita={[1, 2, 3, 4]}
            vazio="Nenhum serviço pago no período."
            linhas={dados.servicos.map((s) => [s.nome, s.quantidade, fmt.brl(s.quantidade ? s.receita / s.quantidade : 0), fmt.brl(s.receita), fmt.pct(pctDe(s.receita, somaServicos))])}
          />
        </Cartao>
        <Cartao titulo="Combinações mais pedidas" subtitulo="Horários concluídos com serviço adicional">
          <Barras itens={dados.combinacoes.map((c) => ({ nome: c.nome, valor: c.vezes, rotulo: `${c.vezes}×`, tom: 'ok' }))} />
        </Cartao>
      </div>
    </div>
  )
}

/* ==================================================== formas de pagamento */

export function Formas({ dados }: { dados: DadosFormas }) {
  const pix = dados.formas.filter((f) => f.forma === 'pix').reduce((s, f) => s + f.valor, 0)
  const site = dados.formas.filter((f) => f.origem === 'site').reduce((s, f) => s + f.valor, 0)
  const tom = (o: OrigemRecebimento) => (o === 'site' ? ('info' as const) : o === 'mensalidade' ? ('ok' as const) : ('destaque' as const))

  useCsv({
    nome: 'faturamento-formas-de-pagamento',
    cabecalho: ['Forma', 'Onde', 'Pagamentos', 'Valor'],
    linhas: dados.formas.map((f) => [FORMA[f.forma] ?? f.forma, ORIGEM[f.origem], f.quantidade, f.valor]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Total recebido', valor: fmt.brl(dados.total), detalhe: 'antes dos estornos' },
          { rotulo: 'PIX', valor: fmt.pct(pctDe(pix, dados.total)), detalhe: fmt.brl(pix) },
          { rotulo: 'Pelo site', valor: fmt.brl(site), detalhe: `${fmt.pct(pctDe(site, dados.total))} do total` },
          {
            rotulo: 'Estornos',
            valor: fmt.brl(dados.estornos.valor),
            detalhe: `${dados.estornos.quantidade} ${dados.estornos.quantidade === 1 ? 'devolução' : 'devoluções'}`,
            tom: dados.estornos.valor > 0 ? 'ruim' : undefined,
          },
        ]}
      />
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Participação" subtitulo="Do total recebido no período">
          <Barras itens={dados.formas.map((f) => ({ nome: `${FORMA[f.forma] ?? f.forma} · ${ORIGEM[f.origem]}`, valor: f.valor, rotulo: fmt.pct(pctDe(f.valor, dados.total)), tom: tom(f.origem) }))} />
        </Cartao>
        <Cartao titulo="Detalhe" corpo={false}>
          <Tabela
            cabecalho={['Forma', 'Onde', 'Pagamentos', 'Valor']}
            alinharDireita={[2, 3]}
            vazio="Nada recebido no período."
            linhas={[
              ...dados.formas.map((f) => [FORMA[f.forma] ?? f.forma, <span key="o" className="text-muted-2">{ORIGEM[f.origem]}</span>, f.quantidade, fmt.brl(f.valor)]),
              ...(dados.formas.length ? [[<b key="t">Total</b>, '', dados.formas.reduce((s, f) => s + f.quantidade, 0), <b key="v">{fmt.brl(dados.total)}</b>]] : []),
            ]}
          />
          <div className="px-4 py-3">
            <Regra>
              Valores brutos: as taxas da maquininha e do Asaas não ficam registradas. O crédito do cliente vem de horários cancelados que ele já
              tinha pago.
            </Regra>
          </div>
        </Cartao>
      </div>
    </div>
  )
}

/* ==================================================================== caixa */

export function Caixa({ dados }: { dados: DadosCaixa }) {
  const { kpis } = dados
  const [soDiferenca, setSoDiferenca] = useState(false)
  const fechamentos = soDiferenca ? dados.fechamentos.filter((f) => f.diferenca != null && Math.abs(f.diferenca) >= 0.01) : dados.fechamentos
  const quando = (iso: string) => format(parseISO(iso), "dd/MM 'às' HH:mm")

  useCsv({
    nome: 'faturamento-caixa',
    cabecalho: ['Fechado em', 'Aberto por', 'Fechado por', 'Inicial', 'Dinheiro recebido', 'Esperado', 'Contado', 'Diferença', 'Observação'],
    linhas: dados.fechamentos.map((f) => [f.fechadoEm.slice(0, 16).replace('T', ' '), f.abertoPor, f.fechadoPor, f.inicial, f.dinheiro, f.esperado, f.contado, f.diferenca, f.observacao]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Fechamentos', valor: fmt.num(kpis.fechamentos, 0), detalhe: kpis.abertos ? `${kpis.abertos} caixa aberto agora` : 'no período' },
          { rotulo: 'Com diferença', valor: fmt.num(kpis.comDiferenca, 0), detalhe: `de ${kpis.fechamentos}`, tom: kpis.comDiferenca ? 'alerta' : undefined },
          {
            rotulo: 'Soma das diferenças',
            valor: fmt.brl(kpis.somaDiferencas),
            detalhe: kpis.somaDiferencas < 0 ? 'faltou dinheiro na gaveta' : kpis.somaDiferencas > 0 ? 'sobrou dinheiro na gaveta' : 'tudo bateu',
            tom: kpis.somaDiferencas < 0 ? 'ruim' : undefined,
          },
          { rotulo: 'Sangrias', valor: fmt.brl(kpis.sangrias.valor), detalhe: `${kpis.sangrias.quantidade} ${kpis.sangrias.quantidade === 1 ? 'retirada' : 'retiradas'}` },
          { rotulo: 'Suprimentos', valor: fmt.brl(kpis.suprimentos.valor), detalhe: `${kpis.suprimentos.quantidade} ${kpis.suprimentos.quantidade === 1 ? 'reforço' : 'reforços'} de troco` },
        ]}
      />

      <Cartao
        titulo="Fechamentos"
        subtitulo="Os mais recentes primeiro"
        corpo={false}
        acao={
          <div role="group" aria-label="Filtrar fechamentos" className="flex gap-1.5">
            {[
              [false, 'Todos'],
              [true, 'Só com diferença'],
            ].map(([v, nome]) => (
              <button
                key={String(v)}
                type="button"
                aria-pressed={soDiferenca === v}
                onClick={() => setSoDiferenca(v as boolean)}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-[11.5px]',
                  soDiferenca === v ? 'border-gold bg-gold/10 font-semibold text-ink-gold' : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                {nome as string}
              </button>
            ))}
          </div>
        }
      >
        <Tabela
          empilhar
          cabecalho={['Fechado em', 'Por', 'Inicial', 'Dinheiro recebido', 'Esperado', 'Contado', 'Diferença']}
          alinharDireita={[2, 3, 4, 5, 6]}
          vazio={soDiferenca ? 'Nenhum fechamento com diferença.' : 'Nenhum caixa fechado no período.'}
          linhas={fechamentos.map((f) => [
            quando(f.fechadoEm),
            f.fechadoPor ?? f.abertoPor ?? '—',
            fmt.brl(f.inicial),
            fmt.brl(f.dinheiro),
            fmt.brl(f.esperado),
            fmt.brl(f.contado),
            f.diferenca == null || Math.abs(f.diferenca) < 0.01 ? (
              <Pill key="d" tom="ok">
                Bateu
              </Pill>
            ) : (
              <Pill key="d" tom={f.diferenca < 0 ? 'ruim' : 'alerta'}>
                {f.diferenca < 0 ? '−' : '+'} {fmt.brl(Math.abs(f.diferenca))}
              </Pill>
            ),
          ])}
        />
      </Cartao>

      <Cartao titulo="Sangrias e suprimentos" corpo={false}>
        <Tabela
          cabecalho={['Dia', 'Tipo', 'Motivo', 'Por', 'Valor']}
          alinharDireita={[4]}
          vazio="Nenhuma sangria ou suprimento no período."
          linhas={dados.movimentos.map((m) => [
            fmt.dia(m.dia),
            <Pill key="t" tom={m.tipo === 'sangria' ? 'neutro' : 'info'}>
              {m.tipo === 'sangria' ? 'Sangria' : 'Suprimento'}
            </Pill>,
            m.motivo ?? '—',
            m.por ?? '—',
            fmt.brl(m.valor),
          ])}
        />
      </Cartao>
      <Regra>Esperado = valor inicial + dinheiro recebido + suprimentos − sangrias. Diferença = o que foi contado no fechamento − o esperado.</Regra>
    </div>
  )
}

/* ================================================================ a receber */

export function Receber({ dados }: { dados: DadosReceber }) {
  useCsv(
    dados.emAndamento
      ? { nome: 'faturamento-a-receber', cabecalho: ['De', 'Até', 'Horários', 'Valor previsto'], linhas: dados.semanas.map((s) => [s.de, s.ate, s.horarios, s.valor]) }
      : null,
  )
  if (!dados.emAndamento) {
    return (
      <Cartao titulo="A receber">
        <Vazio>A previsão aparece com o mês em andamento. Escolha o mês atual no topo da página.</Vazio>
      </Cartao>
    )
  }
  const { kpis } = dados
  const horariosLiquido = kpis.horarios.valor * (1 - kpis.taxaFaltas / 100)
  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Recebido até hoje', valor: fmt.brl(kpis.recebido), detalhe: 'no período' },
          { rotulo: 'Horários marcados', valor: fmt.brl(kpis.horarios.valor), detalhe: `${kpis.horarios.quantidade} ainda não pagos` },
          { rotulo: 'Mensalidades a vencer', valor: fmt.brl(kpis.mensalidades.valor), detalhe: `${kpis.mensalidades.quantidade} cobranças` },
          { rotulo: 'Previsão', valor: fmt.brl(kpis.previsto), detalhe: `descontadas as faltas (${fmt.pct(kpis.taxaFaltas)})`, tom: 'destaque' },
          { rotulo: 'Fechamento previsto', valor: fmt.brl(kpis.fechamento), detalhe: 'recebido + previsão' },
        ]}
      />
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Por semana" subtitulo="Horários marcados, já descontadas as faltas, e as mensalidades">
          <Barras
            itens={[
              ...dados.semanas.map((s) => ({ nome: `${fmt.dia(s.de)} a ${fmt.dia(s.ate)}`, valor: s.valor, rotulo: brl0(s.valor), dica: `${s.horarios} horários · ${fmt.brl(s.valor)}` })),
              ...(kpis.mensalidades.valor > 0 ? [{ nome: 'Mensalidades', valor: kpis.mensalidades.valor, rotulo: brl0(kpis.mensalidades.valor), tom: 'ok' as const }] : []),
            ]}
          />
        </Cartao>
        <Cartao titulo="Período até agora" subtitulo={`Recebido até ${fmt.dia(dados.desde)} e previsto até o fim`}>
          <Barras
            max={kpis.fechamento}
            itens={[
              { nome: 'Recebido', valor: kpis.recebido, rotulo: brl0(kpis.recebido) },
              { nome: 'Previsto', valor: kpis.previsto, rotulo: brl0(kpis.previsto), tom: 'info' },
            ]}
          />
          <div className="mt-3">
            <Regra>
              Previsão = horários marcados e ainda não pagos (pelo preço dos serviços, menos a taxa de faltas dos últimos 90 dias: {fmt.brl(horariosLiquido)}) +
              mensalidades que vencem até o fim do período. {kpis.pixAguardando.quantidade > 0 && `${kpis.pixAguardando.quantidade} PIX aguardando pagamento (${fmt.brl(kpis.pixAguardando.valor)}) já estão nos horários.`}
            </Regra>
          </div>
        </Cartao>
      </div>
    </div>
  )
}

