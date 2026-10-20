import { MessageCircle } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { useCsv } from '../comum/exportar'
import { fmt, linkWhatsApp } from '../comum/formato'
import { CORES_SERIES, DICA, EIXO, milhares } from '../comum/eixos'
import { Barras, Calor, Cartao, Kpis, Legenda, Pessoa, Pill, Regra, Tabela, VariacaoPct } from '../comum/pecas'
import type { Cobrancas as DadosCobrancas, Permanencia as DadosPermanencia, Recorrente as DadosRecorrente, Rentabilidade as DadosRentabilidade } from './tipos'

const CICLO: Record<string, string> = { mensal: 'mensal', trimestral: 'trimestral', anual: 'anual' }

/* ============================================================== recorrente */

export function Recorrente({ dados }: { dados: DadosRecorrente }) {
  const { kpis } = dados
  // Até 4 planos com cor própria; o resto soma em "Outros" (a cor segue o plano, não o ranking).
  const principais = [...dados.planos].sort((a, b) => b.receita - a.receita).slice(0, 4)
  const outros = dados.planos.filter((p) => !principais.includes(p))
  const series = [...principais.map((p, i) => ({ chave: p.id, nome: p.nome, cor: CORES_SERIES[i] })), ...(outros.length ? [{ chave: 'outros', nome: 'Outros planos', cor: CORES_SERIES[4] }] : [])]
  const meses = dados.meses.map((m) => ({
    nome: fmt.mes(m.mes),
    ...Object.fromEntries(principais.map((p) => [p.id, m.porPlano[p.id] ?? 0])),
    outros: outros.reduce((s, p) => s + (m.porPlano[p.id] ?? 0), 0),
  }))

  useCsv({
    nome: 'assinaturas-receita-recorrente',
    cabecalho: ['Mês', ...dados.planos.map((p) => p.nome), 'Entraram', 'Saíram', 'Assinantes no fim'],
    linhas: dados.meses.map((m) => [m.mes, ...dados.planos.map((p) => m.porPlano[p.id] ?? 0), m.entraram, m.sairam, m.fim]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Receita recorrente', valor: fmt.brl(kpis.mrr), detalhe: <VariacaoPct atual={kpis.mrr} anterior={kpis.mrrAnterior} /> },
          { rotulo: 'Assinantes ativos', valor: fmt.num(kpis.ativos, 0), detalhe: `${kpis.novas} ${kpis.novas === 1 ? 'novo' : 'novos'} · ${kpis.canceladas} ${kpis.canceladas === 1 ? 'cancelou' : 'cancelaram'}` },
          { rotulo: 'Cancelamento', valor: fmt.pct(kpis.cancelamento), detalhe: `${kpis.canceladas} de ${kpis.ativosNoInicio} no início do período`, tom: (kpis.cancelamento ?? 0) > 5 ? 'alerta' : undefined },
          { rotulo: 'Mensalidade média', valor: fmt.brl(kpis.mensalidadeMedia), detalhe: 'por assinante, por mês' },
          ...(kpis.inadimplentes ? [{ rotulo: 'Inadimplentes', valor: fmt.num(kpis.inadimplentes, 0), detalhe: 'veja em Cobranças', tom: 'ruim' as const }] : []),
        ]}
      />
      <Cartao titulo="Receita recorrente por mês" subtitulo="Mensalidade das assinaturas ativas no fim de cada mês, por plano">
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={meses} margin={{ top: 8, right: 4, left: -6, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="nome" {...EIXO} />
              <YAxis {...EIXO} tickFormatter={(v: number) => milhares(v)} width={56} />
              <Tooltip {...DICA} formatter={(v) => fmt.brl(Number(v))} />
              {series.map((s, i) => (
                <Bar key={s.chave} dataKey={s.chave} name={s.nome} stackId="m" fill={s.cor} radius={i === series.length - 1 ? [4, 4, 0, 0] : undefined} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Legenda itens={series.map((s) => ({ nome: s.nome, cor: s.cor }))} />
      </Cartao>
      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Cartao titulo="Por plano" corpo={false}>
          <Tabela
            empilhar
            cabecalho={['Plano', 'Assinantes', 'Preço', 'Receita/mês', 'Novas', 'Cancel.']}
            alinharDireita={[1, 2, 3, 4, 5]}
            vazio="Nenhum plano de assinatura."
            linhas={dados.planos.map((p) => [
              <span key="n">
                {p.nome} {!p.ativo && <Pill tom="neutro">fora de venda</Pill>}
              </span>,
              p.assinantes,
              `${fmt.brl(p.preco)} ${CICLO[p.ciclo] && p.ciclo !== 'mensal' ? `(${CICLO[p.ciclo]})` : ''}`,
              fmt.brl(p.receita),
              p.novas,
              p.canceladas,
            ])}
          />
        </Cartao>
        <Cartao titulo="Entradas e saídas" subtitulo="Assinantes por mês" corpo={false}>
          <Tabela
            cabecalho={['Mês', 'Entraram', 'Saíram', 'No fim do mês']}
            alinharDireita={[1, 2, 3]}
            linhas={dados.meses.map((m) => [
              fmt.mesAno(m.mes),
              <span key="e" className="font-semibold text-green-soft">
                +{m.entraram}
              </span>,
              <span key="s" className="font-semibold text-red-soft">
                −{m.sairam}
              </span>,
              m.fim,
            ])}
          />
        </Cartao>
      </div>
      <Regra>
        Receita recorrente = soma das mensalidades das assinaturas ativas (planos trimestrais e anuais divididos por mês). A troca de plano de um assinante não
        fica registrada: vale o plano atual dele. Quem usa pouco o plano aparece em Clientes › Assinantes.
      </Regra>
    </div>
  )
}

/* =============================================================== cobranças */

const SITUACAO = { recusada: { rotulo: 'Cartão recusado', tom: 'ruim' }, aguardando: { rotulo: 'Aguardando', tom: 'alerta' }, inadimplente: { rotulo: 'Inadimplente', tom: 'ruim' } } as const

export function Cobrancas({ dados }: { dados: DadosCobrancas }) {
  const { kpis } = dados

  useCsv({
    nome: 'assinaturas-cobrancas-atrasadas',
    cabecalho: ['Assinante', 'Telefone', 'Plano', 'Valor', 'Vencimento', 'Dias de atraso', 'Situação'],
    linhas: dados.atrasadas.map((a) => [a.nome, a.telefone, a.plano, a.valor, a.vencimento, a.dias, SITUACAO[a.situacao].rotulo]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Pagas no período', valor: fmt.num(kpis.pagas.quantidade, 0), detalhe: fmt.brl(kpis.pagas.valor) },
          { rotulo: 'Pagas em dia', valor: fmt.pct(kpis.emDia), detalhe: `das ${kpis.venceram} que venceram no período` },
          {
            rotulo: 'Em atraso',
            valor: fmt.num(kpis.atrasadas.quantidade, 0),
            detalhe: `${fmt.brl(kpis.atrasadas.valor)}${kpis.recusadas ? ` · ${kpis.recusadas} com cartão recusado` : ''}`,
            tom: kpis.atrasadas.quantidade ? 'ruim' : undefined,
          },
          { rotulo: 'A receber em 4 semanas', valor: fmt.brl(kpis.aReceber.valor), detalhe: `${kpis.aReceber.quantidade} cobranças` },
        ]}
      />
      <Cartao titulo="Em atraso" subtitulo="Mais antigas primeiro · chame para atualizar o cartão" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Assinante', 'Plano', 'Valor', 'Venceu', 'Situação', '']}
          alinharDireita={[2]}
          vazio="Nenhuma mensalidade em atraso."
          linhas={dados.atrasadas.map((a) => {
            const link = linkWhatsApp(
              a.telefone,
              `Oi, ${a.nome.split(' ')[0]}! Tudo bem? A mensalidade do seu ${a.plano} ainda não foi paga${a.situacao === 'recusada' ? ' porque o cartão foi recusado' : ''}. Pode dar uma olhada? Qualquer dúvida é só chamar.`,
            )
            return [
              <Pessoa key="p" id={a.clienteId} nome={a.nome} sub={a.telefone ?? undefined} />,
              a.plano,
              fmt.brl(a.valor),
              a.dias == null ? '—' : `${fmt.ha(a.dias)}${a.cobrancas > 1 ? ` · ${a.cobrancas} cobranças` : ''}`,
              <Pill key="s" tom={SITUACAO[a.situacao].tom}>
                {SITUACAO[a.situacao].rotulo}
              </Pill>,
              link ? (
                <Button key="w" asChild size="sm" variant="outline">
                  <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`Chamar ${a.nome} no WhatsApp`}>
                    <MessageCircle className="size-3.5" aria-hidden /> WhatsApp
                  </a>
                </Button>
              ) : (
                ''
              ),
            ]
          })}
        />
      </Cartao>
      <Cartao titulo="Próximos vencimentos" subtitulo="Pela próxima cobrança das assinaturas ativas">
        <Barras itens={dados.semanas.map((s) => ({ nome: `${fmt.dia(s.de)} a ${fmt.dia(s.ate)}`, valor: s.valor, rotulo: `${fmt.brl(s.valor)} · ${s.quantidade}`, tom: 'ok' }))} />
      </Cartao>
    </div>
  )
}

/* =========================================================== rentabilidade */

export function Rentabilidade({ dados }: { dados: DadosRentabilidade }) {
  const { kpis } = dados
  const destaque = [...dados.planos].filter((p) => p.mensalidade > 0).sort((a, b) => b.usado / b.mensalidade - a.usado / a.mensalidade)[0]

  useCsv({
    nome: 'assinaturas-rentabilidade',
    cabecalho: ['Plano', 'Assinantes', 'Mensalidade média', 'Serviços usados (média)', 'Valor usado (média)', 'Comissão (média)', 'Sobra (média)'],
    linhas: dados.planos.map((p) => [p.nome, p.assinantes, p.mensalidade, p.usos, p.usado, p.comissao, p.sobra]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Sobra média', valor: fmt.brl(kpis.sobraMedia), detalhe: 'por assinante, depois da comissão' },
          { rotulo: 'Usam mais do que pagam', valor: fmt.num(kpis.acima, 0), detalhe: `de ${kpis.assinantes} assinantes`, tom: kpis.acima ? 'alerta' : undefined },
          { rotulo: 'Valor usado no período', valor: fmt.brl(kpis.usado), detalhe: `contra ${fmt.brl(kpis.mensalidades)} em mensalidades` },
          ...(destaque ? [{ rotulo: 'Plano mais usado', valor: destaque.nome, detalhe: `usa ${fmt.brl(destaque.usado)} e paga ${fmt.brl(destaque.mensalidade)}` }] : []),
        ]}
      />
      <Cartao titulo="Por plano" subtitulo="Médias por assinante no período" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Plano', 'Assinantes', 'Mensalidade', 'Serviços usados', 'Valor usado', 'Comissão', 'Sobra']}
          alinharDireita={[1, 2, 3, 4, 5, 6]}
          vazio="Nenhuma assinatura ativa."
          linhas={dados.planos.map((p) => [
            p.nome,
            p.assinantes,
            fmt.brl(p.mensalidade),
            fmt.num(p.usos, 1),
            p.usado > p.mensalidade ? (
              <Pill key="u" tom="alerta">
                {fmt.brl(p.usado)}
              </Pill>
            ) : (
              fmt.brl(p.usado)
            ),
            fmt.brl(p.comissao),
            <b key="s" className={p.sobra < 0 ? 'text-red-soft' : 'text-ink'}>
              {fmt.brl(p.sobra)}
            </b>,
          ])}
        />
      </Cartao>
      <Cartao titulo="Usam mais do que pagam" subtitulo="No período, pelo preço avulso dos serviços que o plano cobriu" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Assinante', 'Plano', 'Usos', 'Paga', 'Usou']}
          alinharDireita={[2, 3, 4]}
          vazio="Ninguém usou mais do que paga no período."
          linhas={dados.acima.map((a) => [<Pessoa key="p" id={a.clienteId} nome={a.nome} />, a.plano, a.usos, fmt.brl(a.paga), <b key="u">{fmt.brl(a.usou)}</b>])}
        />
      </Cartao>
      <Regra>
        Valor usado = preço avulso dos serviços que o plano cobriu (a falta conta como uso, sem comissão). Sobra = mensalidade − comissão desses atendimentos, antes
        das demais despesas. Serviços extras do horário entram quando o plano os cobriu; os pagos à parte, não.
      </Regra>
    </div>
  )
}

/* ============================================================= permanência */

export function Permanencia({ dados }: { dados: DadosPermanencia }) {
  const { kpis } = dados

  useCsv({
    nome: 'assinaturas-permanencia',
    cabecalho: ['Mês de entrada', 'Novos', '1 mês (%)', '2 meses (%)', '3 meses (%)', '4 meses (%)', '5 meses (%)'],
    linhas: dados.coortes.map((c) => [c.mes, c.novos, ...c.continuam]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Permanência média', valor: kpis.permanenciaMeses == null ? '—' : `${fmt.num(kpis.permanenciaMeses, 1)} meses`, detalhe: `de ${kpis.assinaturas} assinaturas` },
          { rotulo: 'Continuam após 3 meses', valor: fmt.pct(kpis.continuam3), detalhe: 'de quem entrou há 3 meses ou mais' },
          { rotulo: 'Continuam após 6 meses', valor: fmt.pct(kpis.continuam6), detalhe: 'de quem entrou há 6 meses ou mais' },
          { rotulo: 'Valor por assinante', valor: fmt.brl(kpis.valorPorAssinante), detalhe: 'mensalidades pagas, em média' },
        ]}
      />
      <Cartao titulo="Continuam assinando" subtitulo="Por mês de entrada · quanto mais escuro, mais continuam">
        <Calor
          max={100}
          colunas={['1 mês', '2 meses', '3 meses', '4 meses', '5 meses']}
          formatar={(v) => `${Math.round(v)}%`}
          linhas={dados.coortes.map((c) => ({ rotulo: `${fmt.mesAno(c.mes)} · ${c.novos} ${c.novos === 1 ? 'novo' : 'novos'}`, valores: c.novos ? c.continuam : c.continuam.map(() => null) }))}
        />
      </Cartao>
      <Regra>
        Cada linha é o mês em que a assinatura começou; cada coluna, quantas continuavam ativas no fim do mês seguinte, dois meses depois e assim por diante.
        Valor por assinante = o que já pagou em mensalidades, menos estornos.
      </Regra>
    </div>
  )
}

