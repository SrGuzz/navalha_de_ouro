import { useState } from 'react'
import { cn } from '@/lib/utils'
import type { SegmentoId, Segmentos as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt } from '../../comum/formato'
import { Cartao, Pessoa, Pill, Regra, Tabela, type Tom } from '../../comum/pecas'

const SOBRE: Record<SegmentoId, { texto: string; acao: string; tom: Tom }> = {
  campeoes: { texto: 'Vêm com frequência, gastam mais e estão em dia.', acao: 'Ofereça o plano de assinatura ou um benefício por indicação.', tom: 'ok' },
  fieis: { texto: 'Vêm sempre, com gasto médio, e estão em dia.', acao: 'Apresente um serviço adicional, como barba ou hidratação.', tom: 'info' },
  novos: { texto: 'Primeira visita nos últimos 60 dias.', acao: 'Lembre a segunda visita perto do intervalo de costume.', tom: 'destaque' },
  ocasionais: { texto: 'Vêm de vez em quando, sem atraso.', acao: 'Dê um motivo para vir mais: cartão fidelidade ou combo.', tom: 'neutro' },
  atencao: { texto: 'Passaram do intervalo de costume.', acao: 'Mande uma mensagem antes que entrem em risco.', tom: 'alerta' },
  em_risco: { texto: 'Passaram 1,5 vez do costume sem voltar.', acao: 'Use a lista "Chame de volta".', tom: 'ruim' },
  hibernando: { texto: 'Mais de 120 dias sem vir.', acao: 'Uma campanha de retorno, sem insistir.', tom: 'neutro' },
}

export function Segmentos({ dados }: { dados: Dados }) {
  const [aberto, setAberto] = useState<SegmentoId>(() => dados.segmentos.find((s) => s.clientes > 0)?.id ?? 'campeoes')
  const atual = dados.segmentos.find((s) => s.id === aberto) ?? dados.segmentos[0]

  useCsv({
    nome: `clientes-segmento-${atual.id}`,
    cabecalho: ['Cliente', 'Telefone', 'Sem vir há (dias)', 'Visitas em 12 meses', 'Gasto em 12 meses'],
    linhas: atual.lista.map((c) => [c.nome, c.telefone, c.semVirDias, c.visitas12, c.gasto12.toFixed(2).replace('.', ',')]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <div role="radiogroup" aria-label="Segmentos" className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {dados.segmentos.map((s) => {
          const sobre = SOBRE[s.id]
          const variacao = s.clientes - s.inicio
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={s.id === aberto}
              onClick={() => setAberto(s.id)}
              className={cn(
                'flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition-colors',
                s.id === aberto ? 'border-gold bg-gold/8' : 'border-border bg-surface-2 hover:border-gold/50',
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-semibold text-ink">{s.nome}</span>
                <Pill tom={sobre.tom}>{fmt.pct(s.pctBase)} da base</Pill>
              </span>
              <span className="text-[20px] leading-tight font-bold text-ink tabular-nums">{fmt.num(s.clientes, 0)} clientes</span>
              <span className="text-[12px] leading-snug text-muted-foreground">{sobre.texto}</span>
              <span className="flex flex-wrap gap-x-3 text-[11.5px] text-muted-2">
                <span>{fmt.pct(s.pctReceita)} do faturamento</span>
                <span className={cn(variacao > 0 && 'text-foreground/80')}>
                  {variacao === 0 ? 'sem mudança no período' : `${variacao > 0 ? '+' : '−'}${Math.abs(variacao)} no período`}
                </span>
              </span>
              <span className="text-[12px] font-semibold text-ink-gold">{sobre.acao}</span>
            </button>
          )
        })}
      </div>

      <Cartao titulo={`${atual.nome}: quem está aqui`} subtitulo={atual.clientes > atual.lista.length ? `Os ${atual.lista.length} que mais gastaram, de ${atual.clientes}` : 'Do maior para o menor gasto em 12 meses'} corpo={false}>
        <Tabela
          cabecalho={['Cliente', 'Sem vir há', 'Visitas em 12 meses', 'Gasto em 12 meses']}
          alinharDireita={[2, 3]}
          vazio="Nenhum cliente neste segmento."
          linhas={atual.lista.map((c) => [<Pessoa key="p" id={c.id} nome={c.nome} sub={c.telefone ?? undefined} />, fmt.dias(c.semVirDias), c.visitas12, fmt.brl(c.gasto12)])}
        />
      </Cartao>

      <Regra>
        Cada cliente entra em um só grupo, nesta ordem: hibernando (120+ dias sem vir), em risco, novos (1ª visita nos últimos 60 dias), precisam de
        atenção (passaram do costume), campeões (entre os 25% que mais vêm e mais gastam, com 4+ visitas no ano), fiéis (3+ visitas no ano) e
        ocasionais. A variação compara com {fmt.data(dados.inicioEm)}.
      </Regra>
    </div>
  )
}
