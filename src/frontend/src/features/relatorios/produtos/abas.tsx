import { useState } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { useCsv } from '../comum/exportar'
import { fmt } from '../comum/formato'
import { Barras, Cartao, Kpis, Pessoa, Pill, Regra, Tabela, VariacaoPct, type Tom } from '../comum/pecas'
import type { Equipe as DadosEquipe, Estoque as DadosEstoque, Margem as DadosMargem, Parados as DadosParados, SituacaoEstoque, Vendas as DadosVendas } from './tipos'

const NoEstoque = ({ nome }: { nome: string }) => (
  <Link to="/admin/estoque" className="font-semibold text-ink hover:text-ink-gold hover:underline">
    {nome}
  </Link>
)

/* ================================================================== vendas */

export function Vendas({ dados }: { dados: DadosVendas }) {
  const { kpis } = dados

  useCsv({
    nome: 'produtos-vendas',
    cabecalho: ['Produto', 'Unidades', 'Receita', 'Lucro bruto'],
    linhas: dados.produtos.map((p) => [p.nome, p.unidades, p.receita, p.lucro]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Receita', valor: fmt.brl(kpis.receita), detalhe: <VariacaoPct atual={kpis.receita} anterior={kpis.receitaAnterior} /> },
          { rotulo: 'Unidades', valor: fmt.num(kpis.unidades, 0), detalhe: 'vendidas nas comandas' },
          { rotulo: 'Lucro bruto', valor: fmt.brl(kpis.lucro), detalhe: kpis.receita ? `${fmt.pct(Math.round((kpis.lucro / kpis.receita) * 1000) / 10)} da receita` : 'receita − custo' },
          { rotulo: 'Comandas com produto', valor: fmt.pct(kpis.comandasComProduto), detalhe: 'das comandas fechadas' },
        ]}
      />
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Mais vendidos" subtitulo="Unidades no período">
          <Barras itens={[...dados.produtos].sort((a, b) => b.unidades - a.unidades).slice(0, 8).map((p) => ({ nome: p.nome, valor: p.unidades, rotulo: `${p.unidades} un`, tom: 'info' }))} />
        </Cartao>
        <Cartao titulo="Receita por mês" subtitulo="Últimos 6 meses">
          <Barras itens={dados.meses.map((m) => ({ nome: fmt.mesAno(m.mes), valor: m.receita, rotulo: fmt.brl(m.receita) }))} />
        </Cartao>
      </div>
      <Cartao titulo="Por produto" subtitulo="Do que mais faturou para o que menos" corpo={false}>
        <Tabela
          cabecalho={['Produto', 'Unidades', 'Receita', 'Lucro bruto']}
          alinharDireita={[1, 2, 3]}
          vazio="Nenhum produto vendido no período."
          linhas={dados.produtos.map((p) => [p.nome, p.unidades, fmt.brl(p.receita), p.lucro == null ? '—' : fmt.brl(p.lucro)])}
        />
      </Cartao>
      <Regra>Lucro bruto = receita − custo × unidades, pelo custo atual do cadastro (o custo na data da venda não fica guardado).</Regra>
    </div>
  )
}

/* ================================================================= estoque */

const SITUACAO: Record<SituacaoEstoque, { rotulo: string; tom: Tom }> = {
  zerado: { rotulo: 'Zerado', tom: 'ruim' },
  abaixo: { rotulo: 'Abaixo do mínimo', tom: 'alerta' },
  ok: { rotulo: 'Ok', tom: 'ok' },
  sobrando: { rotulo: 'Sobrando', tom: 'neutro' },
}
type FiltroEstoque = 'atencao' | 'todos' | 'revenda' | 'insumo'

export function Estoque({ dados }: { dados: DadosEstoque }) {
  const { kpis } = dados
  const [filtro, setFiltro] = useState<FiltroEstoque>('atencao')
  const lista = dados.produtos.filter((p) =>
    filtro === 'atencao' ? p.situacao === 'zerado' || p.situacao === 'abaixo' || p.comprar > 0 : filtro === 'todos' ? true : p.categoria === filtro,
  )
  const filtros: [FiltroEstoque, string][] = [
    ['atencao', 'Pedem atenção'],
    ['todos', 'Todos'],
    ['revenda', 'Revenda'],
    ['insumo', 'Insumos'],
  ]

  useCsv({
    nome: 'produtos-lista-de-compras',
    cabecalho: ['Produto', 'Categoria', 'Estoque', 'Mínimo', 'Comprar', 'Custo unitário', 'Custo da compra'],
    linhas: dados.produtos.filter((p) => p.comprar > 0).map((p) => [p.nome, p.categoria, p.quantidade, p.minimo, p.comprar, p.custo, Math.round(p.comprar * p.custo * 100) / 100]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Em estoque', valor: fmt.brl(kpis.valorCusto), detalhe: `a custo · ${fmt.brl(kpis.valorVenda)} a preço de venda` },
          { rotulo: 'Abaixo do mínimo', valor: fmt.num(kpis.abaixo, 0), detalhe: `de ${kpis.produtos} itens`, tom: kpis.abaixo ? 'alerta' : undefined },
          { rotulo: 'Zerados', valor: fmt.num(kpis.zerados, 0), detalhe: 'sem nenhuma unidade', tom: kpis.zerados ? 'ruim' : undefined },
          { rotulo: 'Para comprar', valor: fmt.brl(kpis.comprarCusto), detalhe: `a custo, para ${dados.diasCompra} dias de venda` },
        ]}
      />
      <div role="group" aria-label="Filtrar estoque" className="flex flex-wrap gap-1.5">
        {filtros.map(([id, nome]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filtro === id}
            onClick={() => setFiltro(id)}
            className={cn(
              'rounded-full border px-3 py-1 text-[12px] transition-colors',
              filtro === id ? 'border-gold bg-gold/10 font-semibold text-ink-gold' : 'border-border text-muted-foreground hover:border-gold/50 hover:text-foreground',
            )}
          >
            {nome}
          </button>
        ))}
      </div>
      <Cartao titulo="Estoque" subtitulo="Os que acabam primeiro no topo · o CSV do topo baixa a lista de compras" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Produto', 'Estoque', 'Mínimo', 'Vende por dia', 'Dura', 'Comprar', 'Situação']}
          alinharDireita={[1, 2, 3, 4, 5]}
          vazio={filtro === 'atencao' ? 'Nenhum produto pedindo reposição. Bom sinal!' : 'Nenhum produto nesta lista.'}
          linhas={lista.map((p) => [
            <span key="n" className="flex flex-col">
              <NoEstoque nome={p.nome} />
              {p.categoria === 'insumo' && <span className="text-[11px] text-muted-2">insumo</span>}
            </span>,
            p.quantidade,
            p.minimo,
            p.categoria === 'insumo' ? '—' : fmt.num(p.porDia, 2),
            p.quantidade <= 0 ? <span key="d" className="text-red-soft">acabou</span> : p.dura == null ? '—' : fmt.dias(p.dura),
            p.comprar ? <b key="c">{p.comprar} un</b> : '—',
            <Pill key="s" tom={SITUACAO[p.situacao].tom}>
              {SITUACAO[p.situacao].rotulo}
            </Pill>,
          ])}
        />
      </Cartao>
      <Regra>
        Dura = estoque ÷ média de venda por dia nos últimos {dados.diasMedia} dias. Comprar = o que falta para {dados.diasCompra} dias de venda ou para chegar ao
        mínimo. Insumos não são vendidos: o sistema só compara com o mínimo, porque o uso deles ainda não é registrado.
      </Regra>
    </div>
  )
}

/* ================================================================== margem */

export function Margem({ dados }: { dados: DadosMargem }) {
  const { kpis } = dados

  useCsv({
    nome: 'produtos-margem',
    cabecalho: ['Produto', 'Custo', 'Venda', 'Margem (%)', 'Unidades no período', 'Lucro no período'],
    linhas: dados.produtos.map((p) => [p.nome, p.custo, p.venda, p.margem, p.unidades, p.lucro]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Margem média', valor: fmt.pct(kpis.margemMedia), detalhe: 'do que foi vendido no período' },
          { rotulo: 'Margem baixa', valor: fmt.num(kpis.margemBaixa, 0), detalhe: `produtos abaixo de ${kpis.limite}%`, tom: kpis.margemBaixa ? 'alerta' : undefined },
          { rotulo: 'Sem preço de venda', valor: fmt.num(kpis.semPreco, 0), detalhe: 'não aparecem para vender', tom: kpis.semPreco ? 'ruim' : undefined },
        ]}
      />
      <Cartao titulo="Margem por produto" subtitulo="Do maior lucro no período para o menor" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Produto', 'Custo', 'Venda', 'Margem', 'Vendidos', 'Lucro no período', '']}
          alinharDireita={[1, 2, 3, 4, 5]}
          vazio="Nenhum produto de revenda cadastrado."
          linhas={dados.produtos.map((p) => [
            <NoEstoque key="n" nome={p.nome} />,
            fmt.brl(p.custo),
            fmt.brl(p.venda),
            fmt.pct(p.margem),
            p.unidades,
            fmt.brl(p.lucro),
            p.situacao === 'sem_preco' ? (
              <Pill key="s" tom="ruim">
                Sem preço de venda
              </Pill>
            ) : p.situacao === 'margem_baixa' ? (
              <Pill key="s" tom="alerta">
                Margem baixa
              </Pill>
            ) : (
              ''
            ),
          ])}
        />
      </Cartao>
      <Regra>Margem = (venda − custo) ÷ venda, pelo custo e preço atuais do cadastro.</Regra>
    </div>
  )
}

/* ================================================================= parados */

export function Parados({ dados }: { dados: DadosParados }) {
  const { kpis } = dados

  useCsv({
    nome: 'produtos-parados',
    cabecalho: ['Produto', 'Estoque', 'Custo', 'Dinheiro parado', 'Última venda', 'Dias sem vender'],
    linhas: dados.produtos.map((p) => [p.nome, p.quantidade, p.custo, p.parado, p.ultimaVenda ?? 'nunca', p.dias]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Produtos parados', valor: fmt.num(kpis.produtos, 0), detalhe: `sem venda há ${kpis.dias} dias ou mais`, tom: kpis.produtos ? 'alerta' : undefined },
          { rotulo: 'Dinheiro parado', valor: fmt.brl(kpis.valor), detalhe: 'estoque desses produtos, a custo' },
        ]}
      />
      <Cartao titulo={`Sem venda há ${kpis.dias} dias ou mais`} subtitulo="Os de mais dinheiro parado primeiro · uma promoção pode girar o estoque" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Produto', 'Estoque', 'Custo', 'Parado', 'Última venda']}
          alinharDireita={[1, 2, 3]}
          vazio="Nenhum produto parado. Todo o estoque está girando."
          linhas={dados.produtos.map((p) => [
            <NoEstoque key="n" nome={p.nome} />,
            p.quantidade,
            fmt.brl(p.custo),
            <b key="p">{fmt.brl(p.parado)}</b>,
            p.ultimaVenda ? `${fmt.data(p.ultimaVenda)} · ${fmt.ha(p.dias)}` : <Pill key="u" tom="alerta">nunca vendeu</Pill>,
          ])}
        />
      </Cartao>
    </div>
  )
}

/* ================================================================== equipe */

export function Equipe({ dados }: { dados: DadosEquipe }) {
  useCsv({
    nome: 'produtos-venda-por-profissional',
    cabecalho: ['Profissional', 'Unidades', 'Receita', 'Comandas', 'Comandas com produto', '% das comandas'],
    linhas: dados.profissionais.map((p) => [p.nome, p.unidades, p.receita, p.comandas, p.comandasComProduto, p.pct]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Cartao titulo="Por profissional" subtitulo="Os produtos de uma comanda contam para o profissional dela" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Profissional', 'Unidades', 'Receita', 'Comandas com produto']}
          alinharDireita={[1, 2, 3]}
          vazio="Nenhuma comanda fechada no período."
          linhas={dados.profissionais.map((p) => [
            <Pessoa key="p" nome={p.nome} sub={`${p.comandas} comandas`} />,
            p.unidades,
            fmt.brl(p.receita),
            `${fmt.pct(p.pct)} · ${p.comandasComProduto} de ${p.comandas}`,
          ])}
        />
      </Cartao>
      <Cartao titulo="Receita de produtos" subtitulo="Por profissional">
        <Barras itens={dados.profissionais.map((p) => ({ nome: p.nome, valor: p.receita, rotulo: fmt.brl(p.receita), tom: 'info' }))} />
      </Cartao>
    </div>
  )
}
