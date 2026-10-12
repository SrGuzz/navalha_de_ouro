import { useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useCsv } from '../comum/exportar'
import { DIAS_CURTOS, DIAS_SEMANA, fmt } from '../comum/formato'
import { Barras, Calor, Cartao, Kpis, Pill, Regra, Tabela, Variacao, type Tom } from '../comum/pecas'
import type { Antecedencia as DadosAntecedencia, FaixaAntecedencia, Mapa as DadosMapa, Perdas as DadosPerdas, Proximos as DadosProximos, Taxa as DadosTaxa } from './tipos'

/** 537 → "8,9 h"; abaixo de 1 hora, em minutos. */
const horas = (min: number) => (min < 60 ? `${min} min` : `${fmt.num(min / 60, 1)} h`)
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const primeiroNome = (nome: string) => nome.split(' ')[0]
const tomOcupacao = (pct: number | null): Tom => (pct == null ? 'neutro' : pct >= 70 ? 'ok' : pct < 50 ? 'alerta' : 'destaque')
/** Segunda a domingo (a semana da barbearia), para ordenar dias da semana. */
const ordemSemana = (s: number) => (s + 6) % 7
const diaComSemana = (d: string) => format(parseISO(d), "EEE dd/MM", { locale: ptBR }).replace(/^\w/, (c) => c.toUpperCase())

/* =================================================================== taxa */

export function Taxa({ dados }: { dados: DadosTaxa }) {
  const { kpis } = dados
  const paradas = kpis.disponivel - kpis.vendido

  useCsv({
    nome: 'ocupacao-taxa',
    cabecalho: ['Profissional', 'Disponível (h)', 'Vendido (h)', 'Parado (h)', 'Ocupação (%)'],
    linhas: dados.porProfissional.map((p) => [p.nome, Math.round(p.disponivel / 6) / 10, Math.round(p.vendido / 6) / 10, Math.round((p.disponivel - p.vendido) / 6) / 10, p.pct]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          {
            rotulo: 'Ocupação',
            valor: fmt.pct(kpis.pct),
            detalhe: kpis.pct != null && kpis.pctAnterior != null ? <Variacao atual={kpis.pct} anterior={kpis.pctAnterior} sufixo=" p.p." /> : 'da agenda vendida',
            tom: tomOcupacao(kpis.pct),
          },
          { rotulo: 'Horas vendidas', valor: horas(kpis.vendido), detalhe: `de ${horas(kpis.disponivel)} disponíveis` },
          { rotulo: 'Horas paradas', valor: horas(paradas), detalhe: 'sem nenhum atendimento' },
          {
            rotulo: 'Receita por hora',
            valor: fmt.brl(kpis.receitaPorHora),
            detalhe: kpis.receitaPorHora ? `horas paradas valem até ${fmt.brl((paradas / 60) * kpis.receitaPorHora)}` : 'serviços ÷ horas atendidas',
          },
        ]}
      />
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Por profissional" subtitulo="Horas vendidas ÷ horas disponíveis">
          <Barras max={100} itens={dados.porProfissional.map((p) => ({ nome: p.nome, valor: p.pct ?? 0, rotulo: fmt.pct(p.pct), tom: tomOcupacao(p.pct) }))} />
        </Cartao>
        <Cartao titulo="Por semana" subtitulo="Ocupação de cada semana do período">
          <Barras
            max={100}
            itens={dados.semanas.map((s) => ({ nome: `${fmt.dia(s.de)} a ${fmt.dia(s.ate)}`, valor: s.pct ?? 0, rotulo: fmt.pct(s.pct), tom: tomOcupacao(s.pct) }))}
          />
        </Cartao>
      </div>
      <Cartao titulo="Horas por profissional" corpo={false}>
        <Tabela
          cabecalho={['Profissional', 'Disponível', 'Vendido', 'Parado', 'Ocupação']}
          alinharDireita={[1, 2, 3, 4]}
          vazio="Nenhum profissional ativo com escala."
          linhas={[
            ...dados.porProfissional.map((p) => [p.nome, horas(p.disponivel), horas(p.vendido), horas(p.disponivel - p.vendido), fmt.pct(p.pct)]),
            [<b key="e">Equipe</b>, horas(kpis.disponivel), horas(kpis.vendido), horas(paradas), <b key="p">{fmt.pct(kpis.pct)}</b>],
          ]}
        />
        <div className="px-4 py-3">
          <Regra>
            Disponível = horário de funcionamento ∩ escala de cada profissional, sem o intervalo, as folgas e os bloqueios. Usa a escala atual: mudanças
            antigas de escala não ficam registradas. Faltas e cancelamentos não contam como horas vendidas.
          </Regra>
        </div>
      </Cartao>
    </div>
  )
}

/* =================================================================== mapa */

export function Mapa({ dados }: { dados: DadosMapa }) {
  const [quem, setQuem] = useState<string | null>(null)
  const celulas = useMemo(() => {
    const porChave = new Map<string, { semana: number; hora: number; disponivel: number; vendido: number }>()
    for (const c of dados.celulas) {
      if (quem && c.barbeiroId !== quem) continue
      const k = `${c.semana}|${c.hora}`
      const atual = porChave.get(k) ?? { semana: c.semana, hora: c.hora, disponivel: 0, vendido: 0 }
      atual.disponivel += c.disponivel
      atual.vendido += c.vendido
      porChave.set(k, atual)
    }
    return [...porChave.values()]
  }, [dados.celulas, quem])
  const semanas = [...new Set(celulas.map((c) => c.semana))].sort((a, b) => ordemSemana(a) - ordemSemana(b))
  const horasDoDia = celulas.length ? Array.from({ length: Math.max(...celulas.map((c) => c.hora)) - Math.min(...celulas.map((c) => c.hora)) + 1 }, (_, i) => Math.min(...celulas.map((c) => c.hora)) + i) : []
  const pct = (c?: { disponivel: number; vendido: number }) => (c && c.disponivel > 0 ? Math.round((c.vendido / c.disponivel) * 100) : null)
  const celula = (s: number, h: number) => celulas.find((c) => c.semana === s && c.hora === h)
  const comPct = celulas.filter((c) => c.disponivel >= 60).map((c) => ({ ...c, pct: pct(c) ?? 0 }))
  const vazias = [...comPct].sort((a, b) => a.pct - b.pct).slice(0, 4)
  const cheias = comPct.filter((c) => c.pct >= 90).sort((a, b) => b.pct - a.pct).slice(0, 4)

  useCsv({
    nome: 'ocupacao-mapa',
    cabecalho: ['Dia da semana', 'Hora', 'Disponível (min)', 'Vendido (min)', 'Ocupação (%)'],
    linhas: celulas.map((c) => [DIAS_SEMANA[c.semana], `${c.hora}h`, c.disponivel, c.vendido, pct(c)]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <div role="group" aria-label="Filtrar por profissional" className="flex flex-wrap gap-1.5">
        {[{ id: null, nome: 'Equipe' }, ...dados.profissionais].map((p) => (
          <button
            key={p.id ?? 'equipe'}
            type="button"
            aria-pressed={quem === p.id}
            onClick={() => setQuem(p.id)}
            className={cn(
              'rounded-full border px-3 py-1 text-[12px] transition-colors',
              quem === p.id ? 'border-gold bg-gold/10 font-semibold text-ink-gold' : 'border-border text-muted-foreground hover:border-gold/50 hover:text-foreground',
            )}
          >
            {p.nome}
          </button>
        ))}
      </div>
      <Cartao titulo="Ocupação por dia e hora" subtitulo="Somando o período; quanto mais escuro, mais cheia">
        {celulas.length === 0 ? (
          <p className="py-6 text-center text-[12.5px] text-muted-foreground">Sem agenda no período.</p>
        ) : (
          <Calor
            max={100}
            colunas={horasDoDia.map((h) => `${h}h`)}
            formatar={(v) => `${v}%`}
            linhas={semanas.map((s) => ({ rotulo: DIAS_SEMANA[s], valores: horasDoDia.map((h) => pct(celula(s, h))) }))}
          />
        )}
      </Cartao>
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Onde sobra espaço" subtitulo="As faixas mais vazias: boas para promoção ou encaixe" corpo={false}>
          <Tabela
            cabecalho={['Faixa', 'Ocupação', 'Horas paradas']}
            alinharDireita={[1, 2]}
            linhas={vazias.map((c) => [`${DIAS_SEMANA[c.semana]}, ${c.hora}h`, `${c.pct}%`, horas(c.disponivel - c.vendido)])}
          />
        </Cartao>
        <Cartao titulo="Onde falta espaço" subtitulo="Acima de 90%: vale abrir mais horários" corpo={false}>
          <Tabela
            cabecalho={['Faixa', 'Ocupação', 'Lista de espera no dia']}
            alinharDireita={[1, 2]}
            vazio="Nenhuma faixa acima de 90% no período."
            linhas={cheias.map((c) => [`${DIAS_SEMANA[c.semana]}, ${c.hora}h`, `${c.pct}%`, dados.esperaPorSemana[String(c.semana)] ?? 0])}
          />
        </Cartao>
      </div>
    </div>
  )
}

/* ================================================================ próximos */

export function Proximos({ dados }: { dados: DadosProximos }) {
  const total = dados.dias.reduce((s, d) => s + d.livres, 0)
  const espera = dados.dias.reduce((s, d) => s + d.espera, 0)
  const maisCheio = dados.dias.length ? [...dados.dias].sort((a, b) => a.livres - b.livres)[0] : null
  const nomes = Object.fromEntries(dados.profissionais.map((p) => [p.id, primeiroNome(p.nome)]))
  const texto = useMemo(() => {
    if (dados.hoje.length === 0) return ''
    const porQuem = new Map<string, string[]>()
    for (const h of dados.hoje.slice(0, 12)) porQuem.set(h.nome, [...(porQuem.get(h.nome) ?? []), hhmm(h.inicioMin).replace(':00', 'h').replace(':', 'h')])
    const partes = [...porQuem.entries()].map(([nome, hs]) => `${hs.join(', ')} com ${primeiroNome(nome)}`)
    return `Ainda temos horários hoje: ${partes.join('; ')}. Marque pelo link do nosso site.`
  }, [dados.hoje])

  useCsv({
    nome: 'ocupacao-proximos-dias',
    cabecalho: ['Dia', 'Livres', ...dados.profissionais.map((p) => p.nome), 'Lista de espera'],
    linhas: dados.dias.map((d) => [d.dia, d.livres, ...dados.profissionais.map((p) => d.porProfissional.find((x) => x.id === p.id)?.livres ?? 0), d.espera]),
  })

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      toast.success('Texto copiado.')
    } catch {
      toast.error('Não deu para copiar. Selecione o texto e copie manualmente.')
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Horários livres', valor: fmt.num(total, 0), detalhe: `de ${dados.duracao} min, nos próximos 7 dias` },
          { rotulo: 'Valem até', valor: fmt.brl(dados.valorMedio != null ? total * dados.valorMedio : null), detalhe: 'no valor médio de um atendimento' },
          { rotulo: 'Na lista de espera', valor: fmt.num(espera, 0), detalhe: 'pedidos para estes dias', tom: espera ? 'info' : undefined },
          { rotulo: 'Dia mais cheio', valor: maisCheio ? diaComSemana(maisCheio.dia) : '—', detalhe: maisCheio ? `${maisCheio.livres} livres` : '' },
        ]}
      />
      <Cartao titulo="Livres por dia e profissional" subtitulo={`Horários de ${dados.duracao} minutos ainda sem cliente`} corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Dia', 'Livres', ...dados.profissionais.map((p) => primeiroNome(p.nome)), 'Lista de espera']}
          alinharDireita={[1, ...dados.profissionais.map((_, i) => i + 2)]}
          vazio="A barbearia não abre nos próximos 7 dias."
          linhas={dados.dias.map((d) => [
            diaComSemana(d.dia),
            <b key="l">{d.livres}</b>,
            ...dados.profissionais.map((p) => {
              const n = d.porProfissional.find((x) => x.id === p.id)?.livres
              return n == null ? <span key={p.id} className="text-muted-2">folga</span> : n === 0 ? <span key={p.id} className="text-muted-2">lotado</span> : n
            }),
            d.espera ? (
              <Pill key="e" tom="info">
                {d.espera} {d.espera === 1 ? 'pedido' : 'pedidos'}
              </Pill>
            ) : (
              '—'
            ),
          ])}
        />
      </Cartao>
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Livres hoje" subtitulo={dados.hojeTotal > dados.hoje.length ? `Os ${dados.hoje.length} primeiros de ${dados.hojeTotal}` : 'A partir de agora'}>
          {dados.hoje.length === 0 ? (
            <p className="text-[12.5px] text-muted-foreground">Hoje não há mais horários livres.</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {dados.hoje.map((h) => (
                <li key={`${h.barbeiroId}-${h.inicioMin}`} className="rounded-lg border border-border bg-surface-1 px-2.5 py-1 text-[12px] tabular-nums">
                  {hhmm(h.inicioMin)} <span className="text-muted-2">{nomes[h.barbeiroId] ?? primeiroNome(h.nome)}</span>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
        <Cartao titulo="Texto para divulgar" subtitulo="Copie e cole no Instagram ou no WhatsApp">
          {texto ? (
            <div className="flex flex-col gap-2.5">
              <p className="rounded-lg border border-dashed border-line-strong bg-surface-1 px-3 py-2.5 text-[12.5px] text-foreground/90 select-all">{texto}</p>
              <Button type="button" size="sm" variant="outline" className="self-start" onClick={copiar}>
                <Copy className="size-3.5" aria-hidden /> Copiar texto
              </Button>
            </div>
          ) : (
            <p className="text-[12.5px] text-muted-foreground">Sem horários livres hoje para divulgar.</p>
          )}
        </Cartao>
      </div>
    </div>
  )
}

/* ============================================================ antecedência */

const FAIXAS: [FaixaAntecedencia, string][] = [
  ['mesmo_dia', 'No mesmo dia'],
  ['1', '1 dia antes'],
  ['2_3', '2 a 3 dias'],
  ['4_7', '4 a 7 dias'],
  ['8_mais', '8 dias ou mais'],
]

export function Antecedencia({ dados }: { dados: DadosAntecedencia }) {
  const pctFaixa = (n: number) => (dados.total ? Math.round((n / dados.total) * 1000) / 10 : null)
  const linhas = [...dados.enchimento].sort((a, b) => ordemSemana(a.semana) - ordemSemana(b.semana))
  const comVespera = linhas.filter((l) => l.vespera != null)
  const antes = comVespera.length ? comVespera.reduce((a, b) => ((b.vespera ?? 0) > (a.vespera ?? 0) ? b : a)) : null
  const emCima = comVespera.length ? comVespera.reduce((a, b) => ((b.vespera ?? 0) < (a.vespera ?? 0) ? b : a)) : null

  useCsv({
    nome: 'ocupacao-antecedencia',
    cabecalho: ['Dia da semana', '7 dias antes (%)', '3 dias antes (%)', 'Véspera (%)', 'No fim (%)'],
    linhas: linhas.map((l) => [DIAS_SEMANA[l.semana], l.antes7, l.antes3, l.vespera, l.final]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Antecedência', valor: fmt.dias(dados.medianaDias), detalhe: 'mediana, entre marcar e ser atendido' },
          { rotulo: 'Marcados no mesmo dia', valor: fmt.pct(pctFaixa(dados.faixas.mesmo_dia)), detalhe: `de ${dados.total} horários` },
          { rotulo: 'Enche antes', valor: antes ? DIAS_SEMANA[antes.semana] : '—', detalhe: antes ? `${fmt.pct(antes.vespera)} vendido na véspera` : '' },
          { rotulo: 'Enche em cima da hora', valor: emCima ? DIAS_SEMANA[emCima.semana] : '—', detalhe: emCima ? `${fmt.pct(emCima.vespera)} vendido na véspera` : '' },
        ]}
      />
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Com quanta antecedência marcam" subtitulo="Horários do período">
          <Barras itens={FAIXAS.map(([k, nome]) => ({ nome, valor: dados.faixas[k], rotulo: `${fmt.pct(pctFaixa(dados.faixas[k]))} · ${dados.faixas[k]}` }))} />
        </Cartao>
        <Cartao titulo="Como a agenda de cada dia enche" subtitulo="Quanto da agenda já estava vendido">
          <Calor
            max={100}
            colunas={['7 dias antes', '3 dias antes', 'Véspera', 'No fim']}
            formatar={(v) => `${Math.round(v)}%`}
            linhas={linhas.map((l) => ({ rotulo: DIAS_CURTOS[l.semana], valores: [l.antes7, l.antes3, l.vespera, l.final] }))}
          />
        </Cartao>
      </div>
      <Regra>Antecedência = início do atendimento − momento em que o horário foi marcado. Cancelados não entram; faltas entram, porque o horário foi vendido.</Regra>
    </div>
  )
}

/* ================================================================== perdas */

export function Perdas({ dados }: { dados: DadosPerdas }) {
  const { kpis } = dados

  useCsv({
    nome: 'ocupacao-horas-perdidas',
    cabecalho: ['Profissional', 'Faltas', 'Faltas (min)', 'Cancelamentos em cima da hora', 'Cancelamentos (min)', 'Dias de folga', 'Folgas (min)', 'Bloqueios (min)'],
    linhas: dados.porProfissional.map((p) => [p.nome, p.faltas, p.faltasMin, p.tardios, p.tardiosMin, p.folgaDias, p.folgaMin, p.bloqueioMin]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Horas perdidas', valor: horas(kpis.minutos), detalhe: `${fmt.pct(kpis.pctDaEscala)} da escala do período`, tom: kpis.minutos ? 'alerta' : undefined },
          { rotulo: 'Valor estimado', valor: fmt.brl(kpis.valorEstimado), detalhe: 'na receita média por hora' },
          { rotulo: 'Faltas', valor: fmt.num(kpis.faltas, 0), detalhe: `${horas(kpis.faltasMin)} · ${fmt.brl(kpis.valorFaltas)} em serviços`, tom: kpis.faltas ? 'ruim' : undefined },
          { rotulo: 'Cancelamentos em cima da hora', valor: fmt.num(kpis.tardios, 0), detalhe: `${horas(kpis.tardiosMin)} · menos de ${kpis.prazoHoras}h antes` },
        ]}
      />
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Cartao titulo="Por motivo" subtitulo="Horas no período">
          <Barras
            itens={[
              { nome: 'Folgas e feriados', valor: kpis.folgaMin, rotulo: horas(kpis.folgaMin), tom: 'neutro' },
              { nome: 'Faltas', valor: kpis.faltasMin, rotulo: horas(kpis.faltasMin), tom: 'ruim' },
              { nome: 'Cancelamento em cima da hora', valor: kpis.tardiosMin, rotulo: horas(kpis.tardiosMin), tom: 'alerta' },
              { nome: 'Bloqueios da agenda', valor: kpis.bloqueioMin, rotulo: horas(kpis.bloqueioMin), tom: 'neutro' },
            ]}
          />
        </Cartao>
        <Cartao titulo="Por profissional" corpo={false}>
          <Tabela
            cabecalho={['Profissional', 'Faltas', 'Cancel. em cima da hora', 'Folgas', 'Bloqueios', 'Total']}
            alinharDireita={[1, 2, 3, 4, 5]}
            vazio="Nenhum profissional ativo."
            linhas={dados.porProfissional.map((p) => [
              p.nome,
              p.faltas ? `${p.faltas} · ${horas(p.faltasMin)}` : '—',
              p.tardios ? `${p.tardios} · ${horas(p.tardiosMin)}` : '—',
              p.folgaDias ? `${p.folgaDias} ${p.folgaDias === 1 ? 'dia' : 'dias'}` : '—',
              p.bloqueioMin ? horas(p.bloqueioMin) : '—',
              <b key="t">{horas(p.faltasMin + p.tardiosMin + p.folgaMin + p.bloqueioMin)}</b>,
            ])}
          />
        </Cartao>
      </div>
      <Regra>
        Faltas e cancelamentos em cima da hora contam a duração do horário. Folgas e bloqueios contam as horas que o profissional teria de agenda. A lista
        de clientes faltosos fica em Clientes › Faltas e cancelamentos.
      </Regra>
    </div>
  )
}
