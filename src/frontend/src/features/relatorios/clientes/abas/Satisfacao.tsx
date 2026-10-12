import { MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AvaliacaoDoRelatorio, Satisfacao as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt, linkWhatsApp } from '../../comum/formato'
import { Barras, Cartao, Kpis, Pessoa, Regra, Tabela, Vazio, type Tom } from '../../comum/pecas'

function Estrelas({ n }: { n: number }) {
  return (
    <span className="text-[12px] tracking-wider text-amber" aria-label={`${n} de 5 estrelas`}>
      {'★'.repeat(n)}
      <span className="text-line-strong">{'★'.repeat(5 - n)}</span>
    </span>
  )
}

const TOM_ESTRELA: Record<number, Tom> = { 5: 'ok', 4: 'ok', 3: 'alerta', 2: 'ruim', 1: 'ruim' }

export function Satisfacao({ dados }: { dados: Dados }) {
  const { kpis } = dados
  const mensagem = (a: AvaliacaoDoRelatorio) =>
    `Oi, ${a.cliente.split(' ')[0]}! Vi a sua avaliação${a.data ? ` do dia ${fmt.dia(a.data)}` : ''} e queria entender melhor o que aconteceu para a gente melhorar. Pode me contar?`

  useCsv({
    nome: 'clientes-avaliacoes',
    cabecalho: ['Data', 'Cliente', 'Telefone', 'Profissional', 'Estrelas', 'Comentário'],
    linhas: [...dados.baixas, ...dados.comentarios.filter((c) => c.estrelas > 3)].map((a) => [a.data, a.cliente, a.telefone, a.profissional, a.estrelas, a.comentario]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Nota média no período', valor: kpis.media == null ? '—' : `${fmt.num(kpis.media)} ★`, tom: kpis.media != null && kpis.media < 4 ? 'alerta' : undefined },
          { rotulo: 'Nota geral', valor: kpis.mediaGeral == null ? '—' : `${fmt.num(kpis.mediaGeral)} ★`, detalhe: `${fmt.num(kpis.totalGeral, 0)} avaliações desde o início` },
          { rotulo: 'Avaliações no período', valor: fmt.num(kpis.avaliacoes, 0), detalhe: `${fmt.pct(kpis.pctAvaliados)} dos atendimentos` },
          { rotulo: 'Avaliações baixas', valor: fmt.num(kpis.baixas, 0), detalhe: '3 estrelas ou menos', tom: kpis.baixas ? 'ruim' : undefined },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Distribuição das notas" subtitulo="No período">
          <Barras itens={dados.distribuicao.map((d) => ({ nome: `${d.estrelas} ${d.estrelas === 1 ? 'estrela' : 'estrelas'}`, valor: d.avaliacoes, rotulo: fmt.num(d.avaliacoes, 0), tom: TOM_ESTRELA[d.estrelas] }))} />
        </Cartao>
        <Cartao titulo="Por profissional" subtitulo="Média no período" corpo={false}>
          <Tabela
            cabecalho={['Profissional', 'Nota', 'Avaliações']}
            alinharDireita={[2]}
            vazio="Nenhuma avaliação no período."
            linhas={dados.profissionais.map((p) => [
              <Pessoa key="p" nome={p.nome} />,
              <span key="n" className="whitespace-nowrap">
                <Estrelas n={Math.round(p.media)} /> <b className="text-ink tabular-nums">{fmt.num(p.media)}</b>
              </span>,
              p.avaliacoes,
            ])}
          />
        </Cartao>
      </div>

      <Cartao titulo="Avaliações baixas para responder" subtitulo="3 estrelas ou menos no período" corpo={false}>
        <Tabela
          cabecalho={['Cliente', 'Nota', 'Comentário', 'Profissional', '']}
          vazio="Nenhuma avaliação baixa no período."
          linhas={dados.baixas.map((a) => {
            const link = linkWhatsApp(a.telefone, mensagem(a))
            return [
              <Pessoa key="p" id={a.clienteId} nome={a.cliente} sub={fmt.data(a.data)} />,
              <Estrelas key="e" n={a.estrelas} />,
              <span key="c" className="block max-w-80 text-foreground/85">
                {a.comentario || <span className="text-muted-2">sem comentário</span>}
              </span>,
              a.profissional ?? '—',
              link ? (
                <Button key="w" asChild size="sm" variant="outline">
                  <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`Responder ${a.cliente} no WhatsApp`}>
                    <MessageCircle className="size-3.5" aria-hidden /> Responder
                  </a>
                </Button>
              ) : (
                ''
              ),
            ]
          })}
        />
      </Cartao>

      <Cartao titulo="Comentários recentes" subtitulo="O que os clientes escreveram no período">
        {dados.comentarios.length === 0 ? (
          <Vazio>Nenhum comentário no período.</Vazio>
        ) : (
          <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {dados.comentarios.map((a) => (
              <li key={a.id} className="flex flex-col gap-1 rounded-lg border border-border bg-surface-1/60 px-3.5 py-2.5">
                <Estrelas n={a.estrelas} />
                <p className="text-[12.5px] text-foreground/90">“{a.comentario}”</p>
                <span className="text-[11px] text-muted-2">
                  {a.cliente}
                  {a.profissional ? ` · com ${a.profissional}` : ''} · {fmt.dia(a.data)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Cartao>

      <Regra>As avaliações são feitas pelos clientes depois do atendimento, de 1 a 5 estrelas.</Regra>
    </div>
  )
}
