import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useCsv } from '../comum/exportar'
import { fmt } from '../comum/formato'
import { Spark } from '../comum/graficos'
import { Barras, Cartao, Kpis, Pessoa, Pill, Regra, Tabela, VariacaoPct, type Tom } from '../comum/pecas'
import type { Desempenho as DadosDesempenho, Extrato as DadosExtrato, PorProfissional as DadosPorProfissional, PorServico as DadosPorServico } from './tipos'

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/* ============================================================ profissional */

export function PorProfissional({ dados }: { dados: DadosPorProfissional }) {
  const { kpis } = dados
  const mesesTexto = dados.meses.length ? `${fmt.mesAno(dados.meses[0])} a ${fmt.mesAno(dados.meses[dados.meses.length - 1])}` : ''

  useCsv({
    nome: 'comissoes-por-profissional',
    cabecalho: ['Profissional', 'Atendimentos', 'Produção', 'Comissão', '% efetivo', 'Produção no período anterior', ...dados.meses],
    linhas: dados.profissionais.map((p) => [p.nome, p.atendimentos, p.producao, p.comissao, p.pct, p.producaoAnterior, ...p.historico]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Comissões do período', valor: fmt.brl(kpis.comissao), detalhe: <VariacaoPct atual={kpis.comissao} anterior={kpis.comissaoAnterior} /> },
          { rotulo: 'Produção da equipe', valor: fmt.brl(kpis.producao), detalhe: `${fmt.num(kpis.atendimentos, 0)} atendimentos concluídos` },
          { rotulo: '% efetivo', valor: fmt.pct(kpis.pct), detalhe: 'comissão ÷ produção' },
          { rotulo: 'Fica com a casa', valor: fmt.brl(kpis.casa), detalhe: 'produção − comissão, antes das despesas' },
        ]}
      />
      <Cartao titulo="Comissão por profissional" subtitulo={`Produção nos últimos 6 meses: ${mesesTexto}`} corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Profissional', 'Atend.', 'Produção', 'Comissão', '% efetivo', 'Produção vs. anterior', '6 meses']}
          alinharDireita={[1, 2, 3, 4]}
          vazio="Nenhum atendimento concluído no período."
          linhas={dados.profissionais.map((p) => [
            <Pessoa key="p" nome={p.nome} />,
            p.atendimentos,
            fmt.brl(p.producao),
            <b key="c" className="text-ink">
              {fmt.brl(p.comissao)}
            </b>,
            fmt.pct(p.pct),
            <VariacaoPct key="v" atual={p.producao} anterior={p.producaoAnterior} texto="" />,
            <Spark key="s" valores={p.historico} rotulo={`Produção de ${p.nome}: ${p.historico.map((v) => fmt.brl(v)).join(', ')}`} />,
          ])}
        />
      </Cartao>
      <Cartao titulo="Comissão" subtitulo="Por profissional, no período">
        <Barras itens={dados.profissionais.map((p) => ({ nome: p.nome, valor: p.comissao, rotulo: fmt.brl(p.comissao) }))} />
      </Cartao>
      <Regra>
        Mesma conta da tela Equipe: cada serviço do horário (inclusive os adicionais) vezes a % de comissão do serviço. Os atendimentos pelo plano entram
        pelo preço de tabela.
      </Regra>
    </div>
  )
}

/* ================================================================= extrato */

export function Extrato({ dados, escolher }: { dados: DadosExtrato; escolher: (id: string) => void }) {
  const [limite, setLimite] = useState(50)
  const { totais } = dados
  const nome = dados.profissionais.find((p) => p.id === dados.profissional)?.nome ?? '—'

  useCsv({
    nome: `comissoes-extrato-${nome.toLowerCase().split(' ')[0] || 'profissional'}`,
    cabecalho: ['Dia', 'Início', 'Cliente', 'Serviço', 'Valor', '% comissão', 'Comissão', 'Plano'],
    linhas: dados.linhas.flatMap((l) => l.itens.map((i) => [l.data, hhmm(l.inicioMin), l.cliente, i.nome, i.valor, i.pct, i.comissao, l.plano ? 'sim' : 'não'])),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <div role="group" aria-label="Escolher profissional" className="flex flex-wrap gap-1.5">
        {dados.profissionais.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === dados.profissional}
            onClick={() => {
              setLimite(50)
              escolher(p.id)
            }}
            className={cn(
              'rounded-full border px-3 py-1 text-[12px] transition-colors',
              p.id === dados.profissional ? 'border-gold bg-gold/10 font-semibold text-ink-gold' : 'border-border text-muted-foreground hover:border-gold/50 hover:text-foreground',
            )}
          >
            {p.nome} · {p.atendimentos}
          </button>
        ))}
      </div>
      <Kpis
        itens={[
          { rotulo: 'Atendimentos', valor: fmt.num(totais.atendimentos, 0), detalhe: nome },
          { rotulo: 'Produção', valor: fmt.brl(totais.producao), detalhe: 'valor dos serviços' },
          { rotulo: 'Comissão', valor: fmt.brl(totais.comissao), detalhe: `${fmt.pct(totais.producao ? Math.round((totais.comissao / totais.producao) * 1000) / 10 : null)} efetivo`, tom: 'destaque' },
          { rotulo: 'Pelo plano', valor: fmt.num(totais.peloPlano, 0), detalhe: 'atendimentos de assinantes' },
        ]}
      />
      <Cartao titulo="Atendimentos" subtitulo="Os mais recentes primeiro · exporte em CSV para entregar ao profissional" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Dia', 'Cliente', 'Serviços', 'Valor', 'Comissão']}
          alinharDireita={[3, 4]}
          vazio="Nenhum atendimento concluído deste profissional no período."
          linhas={dados.linhas.slice(0, limite).map((l) => [
            <span key="d" className="whitespace-nowrap">
              {fmt.dia(l.data)} <span className="text-muted-2">{hhmm(l.inicioMin)}</span>
            </span>,
            <Pessoa key="p" id={l.clienteId} nome={l.cliente} />,
            <span key="s" className="flex flex-col gap-0.5">
              {l.itens.map((i, k) => (
                <span key={k}>
                  {i.nome} <span className="text-[11px] text-muted-2">· {fmt.brl(i.valor)} × {fmt.pct(i.pct)}</span>
                </span>
              ))}
              {l.plano && (
                <span>
                  <Pill tom="info">plano</Pill>
                </span>
              )}
            </span>,
            fmt.brl(l.valor),
            <b key="c" className="text-ink">
              {fmt.brl(l.comissao)}
            </b>,
          ])}
        />
        {dados.linhas.length > limite && (
          <div className="border-t border-border/60 px-4 py-2.5 text-center">
            <button type="button" onClick={() => setLimite((l) => l + 50)} className="text-[12.5px] font-semibold text-ink-gold hover:underline">
              Mostrar mais ({dados.linhas.length - limite} restantes)
            </button>
          </div>
        )}
      </Cartao>
    </div>
  )
}

/* ================================================================= serviço */

export function PorServico({ dados }: { dados: DadosPorServico }) {
  const total = (campo: 'producao' | 'comissao' | 'casa' | 'quantidade') => dados.servicos.reduce((s, x) => s + x[campo], 0)

  useCsv({
    nome: 'comissoes-por-servico',
    cabecalho: ['Serviço', 'Vezes', 'Produção', '% comissão', 'Comissão', 'Fica com a casa'],
    linhas: dados.servicos.map((s) => [s.nome, s.quantidade, s.producao, s.pct, s.comissao, s.casa]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Cartao titulo="Produção e comissão por serviço" subtitulo="Um horário com adicionais conta cada serviço; os do plano entram pelo preço de tabela" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Serviço', 'Vezes', 'Produção', '% comissão', 'Comissão', 'Fica com a casa']}
          alinharDireita={[1, 2, 3, 4, 5]}
          vazio="Nenhum atendimento concluído no período."
          linhas={[
            ...dados.servicos.map((s) => [
              s.nome,
              s.quantidade,
              fmt.brl(s.producao),
              fmt.pct(s.pct),
              fmt.brl(s.comissao),
              <b key="c" className="text-ink">
                {fmt.brl(s.casa)}
              </b>,
            ]),
            ...(dados.servicos.length
              ? [[<b key="t">Total</b>, total('quantidade'), fmt.brl(total('producao')), '', fmt.brl(total('comissao')), <b key="c">{fmt.brl(total('casa'))}</b>]]
              : []),
          ]}
        />
      </Cartao>
      <Cartao titulo="Fica com a casa" subtitulo="Por serviço, antes das despesas e dos produtos usados">
        <Barras itens={dados.servicos.map((s) => ({ nome: s.nome, valor: s.casa, rotulo: fmt.brl(s.casa), tom: 'ok' }))} />
      </Cartao>
    </div>
  )
}

/* ============================================================== desempenho */

type Linha = DadosDesempenho['profissionais'][number]

/** Destaca o melhor (verde) e o que pede atenção (amarelo) de cada coluna. */
function destaque(lista: Linha[], campo: keyof Linha, menorEhMelhor = false) {
  const valores = lista.map((p) => p[campo]).filter((v): v is number => typeof v === 'number')
  if (valores.length < 2 || Math.min(...valores) === Math.max(...valores)) return () => undefined
  const melhor = menorEhMelhor ? Math.min(...valores) : Math.max(...valores)
  const pior = menorEhMelhor ? Math.max(...valores) : Math.min(...valores)
  return (v: unknown): Tom | undefined => (v === melhor ? 'ok' : v === pior ? 'alerta' : undefined)
}

function Celula({ tom, children }: { tom?: Tom; children: ReactNode }) {
  return tom ? <Pill tom={tom}>{children}</Pill> : <>{children}</>
}

export function Desempenho({ dados }: { dados: DadosDesempenho }) {
  const p = dados.profissionais
  const tom = {
    ocupacao: destaque(p, 'ocupacao'),
    ticket: destaque(p, 'ticket'),
    retorno: destaque(p, 'retorno'),
    nota: destaque(p, 'nota'),
    faltas: destaque(p, 'faltas', true),
    produtosReceita: destaque(p, 'produtosReceita'),
  }

  useCsv({
    nome: 'comissoes-desempenho-da-equipe',
    cabecalho: ['Profissional', 'Atendimentos', 'Produção', 'Ticket médio', 'Ocupação (%)', 'Novos que voltaram (%)', 'Nota', 'Avaliações', 'Faltas', 'Produtos (un)', 'Produtos (R$)'],
    linhas: p.map((x) => [x.nome, x.atendimentos, x.producao, x.ticket, x.ocupacao, x.retorno, x.nota, x.avaliacoes, x.faltas, x.produtosUnidades, x.produtosReceita]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Cartao titulo="Lado a lado" subtitulo="Em verde o melhor de cada coluna; em amarelo o que pede atenção" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Profissional', 'Ocupação', 'Ticket médio', 'Novos que voltaram', 'Nota', 'Faltas', 'Produtos vendidos']}
          alinharDireita={[1, 2, 3, 4, 5, 6]}
          vazio="Nenhum profissional ativo."
          linhas={p.map((x) => [
            <Pessoa key="p" nome={x.nome} sub={`${x.atendimentos} atendimentos`} />,
            <Celula key="o" tom={tom.ocupacao(x.ocupacao)}>
              {fmt.pct(x.ocupacao)}
            </Celula>,
            <Celula key="t" tom={tom.ticket(x.ticket)}>
              {fmt.brl(x.ticket)}
            </Celula>,
            <Celula key="r" tom={tom.retorno(x.retorno)}>
              {x.novos ? `${fmt.pct(x.retorno)} de ${x.novos}` : '—'}
            </Celula>,
            <Celula key="n" tom={tom.nota(x.nota)}>
              {x.nota == null ? '—' : `${fmt.num(x.nota, 1)} (${x.avaliacoes})`}
            </Celula>,
            <Celula key="f" tom={tom.faltas(x.faltas)}>
              {x.faltas}
            </Celula>,
            <Celula key="v" tom={tom.produtosReceita(x.produtosReceita)}>
              {x.produtosUnidades ? `${fmt.brl(x.produtosReceita)} · ${x.produtosUnidades} un` : '—'}
            </Celula>,
          ])}
        />
      </Cartao>
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Novos que voltaram" subtitulo="Clientes da 1ª visita com cada um, que voltaram em até 60 dias">
          <Barras max={100} itens={p.filter((x) => x.novos).map((x) => ({ nome: x.nome, valor: x.retorno ?? 0, rotulo: fmt.pct(x.retorno), tom: (x.retorno ?? 0) >= 55 ? 'ok' : 'alerta' }))} />
        </Cartao>
        <Cartao titulo="Produtos vendidos" subtitulo="Nas comandas de cada profissional">
          <Barras itens={p.map((x) => ({ nome: x.nome, valor: x.produtosReceita, rotulo: fmt.brl(x.produtosReceita), tom: 'info' }))} />
        </Cartao>
      </div>
      <Regra>
        Ocupação: horas vendidas ÷ horas da escala no período. Novos que voltaram: clientes cuja 1ª visita foi com o profissional (de 8 a 2 meses atrás) e
        que voltaram em até 60 dias. Nota: média das avaliações do período.
      </Regra>
    </div>
  )
}
