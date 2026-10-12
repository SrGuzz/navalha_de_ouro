import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Check, MessageCircle, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useBarbearia } from '@/features/configuracoes/api'
import { cn } from '@/lib/utils'
import { useRegistrarContato, type ChameDeVolta as Dados, type ClienteParaChamar, type GrupoChame } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt, linkWhatsApp } from '../../comum/formato'
import { Cartao, Kpis, Pessoa, Pill, Regra, Tabela, type Tom } from '../../comum/pecas'

type Filtro = 'chamar' | GrupoChame | 'chamados'

const SITUACAO: Record<GrupoChame, { rotulo: string; tom: Tom }> = {
  atrasados: { rotulo: 'Atrasado', tom: 'alerta' },
  em_risco: { rotulo: 'Em risco', tom: 'ruim' },
  sumiram: { rotulo: 'Sumiu (90+ dias)', tom: 'neutro' },
  assinantes: { rotulo: 'Assinante sem vir', tom: 'info' },
}

const CHAVE_MENSAGEM = 'navalha-mensagem-chame-de-volta'
const MENSAGEM_PADRAO =
  'Oi, {nome}! Sentimos sua falta aqui na {barbearia}. Já faz {tempo} desde o seu último {servico}{com_profissional}. Quer que eu reserve um horário essa semana? É só responder aqui ou agendar pelo site: {link}'

function lerMensagem(): string {
  try {
    return localStorage.getItem(CHAVE_MENSAGEM) || MENSAGEM_PADRAO
  } catch {
    return MENSAGEM_PADRAO
  }
}

/** Troca {nome}, {servico}… pelos dados do cliente. */
function montarMensagem(modelo: string, c: ClienteParaChamar, barbearia: string): string {
  const semanas = Math.round(c.semVirDias / 7)
  const tempo = c.semVirDias < 14 ? `${c.semVirDias} dias` : semanas < 9 ? `${semanas} semanas` : `${Math.round(c.semVirDias / 30)} meses`
  const trocas: Record<string, string> = {
    nome: c.nome.split(' ')[0],
    barbearia,
    tempo,
    servico: (c.servico ?? 'atendimento').toLowerCase(),
    profissional: c.profissional ?? '',
    com_profissional: c.profissional ? ` com o ${c.profissional.split(' ')[0]}` : '',
    link: window.location.origin,
  }
  return modelo.replace(/\{(\w+)\}/g, (inteiro, chave: string) => trocas[chave] ?? inteiro)
}

export function ChameDeVolta({ dados }: { dados: Dados }) {
  const { data: barbearia } = useBarbearia()
  const registrar = useRegistrarContato()
  const [filtro, setFiltro] = useState<Filtro>('chamar')
  const [limite, setLimite] = useState(30)
  const [modelo, setModelo] = useState(lerMensagem)
  const [editando, setEditando] = useState(false)
  const nomeBarbearia = barbearia?.nome ?? 'barbearia'
  const recente = Date.now() - dados.chamadoRecenteDias * 86_400_000

  const filtrados = useMemo(() => {
    return dados.clientes.filter((c) => {
      switch (filtro) {
        case 'chamar':
          return c.grupo === 'atrasados' || c.grupo === 'em_risco'
        case 'chamados':
          return c.chamadoEm !== null
        case 'assinantes':
          return c.assinante && c.semVirDias > 30
        default:
          return c.grupo === filtro
      }
    })
  }, [dados.clientes, filtro])

  const filtros: { id: Filtro; rotulo: string; qtd: number }[] = [
    { id: 'chamar', rotulo: 'Para chamar', qtd: dados.contagem.atrasados + dados.contagem.em_risco },
    { id: 'atrasados', rotulo: 'Atrasados', qtd: dados.contagem.atrasados },
    { id: 'em_risco', rotulo: 'Em risco', qtd: dados.contagem.em_risco },
    { id: 'sumiram', rotulo: 'Sumiram (90+ dias)', qtd: dados.contagem.sumiram },
    { id: 'assinantes', rotulo: 'Assinantes sem vir', qtd: dados.contagem.assinantes },
    { id: 'chamados', rotulo: 'Já chamados', qtd: dados.contagem.chamados },
  ]

  useCsv({
    nome: `clientes-chame-de-volta-${filtro}`,
    cabecalho: ['Cliente', 'Telefone', 'Situação', 'Costuma vir (dias)', 'Sem vir há (dias)', 'Última visita', 'Serviço habitual', 'Profissional', 'Gasto médio/mês', 'Chamado em'],
    linhas: filtrados.map((c) => [
      c.nome,
      c.telefone,
      SITUACAO[c.grupo].rotulo,
      c.costumeDias,
      c.semVirDias,
      c.ultimaVisita,
      c.servico,
      c.profissional,
      c.gastoMensal.toFixed(2).replace('.', ','),
      c.chamadoEm ? c.chamadoEm.slice(0, 10) : '',
    ]),
  })

  function salvarModelo(texto: string) {
    setModelo(texto)
    try {
      localStorage.setItem(CHAVE_MENSAGEM, texto)
    } catch {
      // Sem armazenamento (janela anônima): vale só nesta visita.
    }
  }

  function marcar(c: ClienteParaChamar, canal: 'whatsapp' | 'telefone') {
    registrar.mutate(
      { clienteId: c.id, canal },
      { onSuccess: () => canal === 'telefone' && toast.success(`${c.nome.split(' ')[0]} marcado como chamado.`) },
    )
  }

  const visiveis = filtrados.slice(0, limite)

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Clientes para chamar', valor: fmt.num(dados.kpis.paraChamar, 0), detalhe: 'atrasados e em risco, sem contato recente' },
          { rotulo: 'Gasto parado por mês', valor: fmt.brl(dados.kpis.gastoParado), detalhe: 'o que esses clientes costumam gastar' },
          { rotulo: 'Voltaram depois do contato', valor: fmt.pct(dados.kpis.voltaramAposContato), detalhe: 'dos chamados nos últimos 60 dias' },
          { rotulo: 'Chamados nos últimos 30 dias', valor: fmt.num(dados.kpis.chamados30, 0), detalhe: 'contatos registrados aqui' },
        ]}
      />

      <div role="group" aria-label="Filtrar lista" className="flex flex-wrap gap-1.5">
        {filtros.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filtro === f.id}
            onClick={() => {
              setFiltro(f.id)
              setLimite(30)
            }}
            className={cn(
              'rounded-full border px-3 py-1 text-[12px] transition-colors',
              filtro === f.id ? 'border-gold bg-gold/10 font-semibold text-ink-gold' : 'border-border text-muted-foreground hover:border-gold/50 hover:text-foreground',
            )}
          >
            {f.rotulo} · {f.qtd}
          </button>
        ))}
      </div>

      <Cartao titulo="Lista para chamar" subtitulo="Quem costuma gastar mais vem primeiro · clique no nome para abrir a ficha" corpo={false}>
        <Tabela
          empilhar
          cabecalho={['Cliente', 'Costuma vir', 'Sem vir há', 'Serviço habitual', 'Situação', '']}
          vazio={filtro === 'chamar' ? 'Ninguém passou do tempo de costume. Bom sinal!' : 'Ninguém neste grupo.'}
          linhas={visiveis.map((c) => {
            const link = linkWhatsApp(c.telefone, montarMensagem(modelo, c, nomeBarbearia))
            const chamadoRecente = c.chamadoEm !== null && new Date(c.chamadoEm).getTime() >= recente
            const alem = Math.max(0, c.semVirDias - c.costumeDias)
            return [
              <Pessoa key="p" id={c.id} nome={c.nome} sub={c.telefone ?? 'sem telefone'} />,
              <span key="c" className="whitespace-nowrap">
                a cada {c.costumeDias} dias
                {!c.costumeProprio && <span className="block text-[11px] text-muted-2">média da barbearia</span>}
              </span>,
              <div key="s" className="min-w-28">
                <div className="font-semibold text-ink tabular-nums">{fmt.dias(c.semVirDias)}</div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                  <div className="h-full rounded-full bg-amber" style={{ width: `${Math.min(100, (c.semVirDias / (c.costumeDias * 2.5)) * 100)}%` }} />
                </div>
                {alem > 0 && <div className="mt-0.5 text-[11px] text-muted-2">{alem} além do costume</div>}
              </div>,
              <span key="sv">
                {c.servico ?? '—'}
                {c.profissional && <span className="block text-[11.5px] text-muted-2">{c.profissional}</span>}
              </span>,
              <div key="st" className="flex flex-col items-start gap-1">
                <Pill tom={SITUACAO[c.grupo].tom}>{SITUACAO[c.grupo].rotulo}</Pill>
                {c.assinante && c.grupo !== 'assinantes' && <Pill tom="info">{c.plano ?? 'Assinante'}</Pill>}
                {c.chamadoEm && <span className="text-[11px] text-muted-2">chamado {fmt.ha(Math.floor((Date.now() - new Date(c.chamadoEm).getTime()) / 86_400_000))}</span>}
              </div>,
              <div key="a" className="flex justify-end gap-1.5 max-md:[&>a]:flex-1">
                {link ? (
                  <Button asChild size="sm" variant={chamadoRecente ? 'outline' : 'default'}>
                    <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => marcar(c, 'whatsapp')} aria-label={`Chamar ${c.nome} no WhatsApp`}>
                      <MessageCircle className="size-3.5" aria-hidden /> WhatsApp
                    </a>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="md:w-7 md:px-0"
                  onClick={() => marcar(c, 'telefone')}
                  disabled={registrar.isPending}
                  aria-label={`Marcar ${c.nome} como chamado`}
                  title="Já chamei (ligação, pessoalmente…)"
                >
                  <Check className="size-3.5" aria-hidden />
                  {/* No celular não há dica ao passar o mouse: o texto fica à vista. */}
                  <span className="md:hidden">Já chamei</span>
                </Button>
              </div>,
            ]
          })}
        />
        {filtrados.length > limite && (
          <div className="border-t border-border/60 px-4 py-2.5 text-center">
            <button type="button" onClick={() => setLimite((l) => l + 30)} className="text-[12.5px] font-semibold text-ink-gold hover:underline">
              Mostrar mais ({filtrados.length - limite} restantes)
            </button>
          </div>
        )}
      </Cartao>

      <Cartao
        titulo="Mensagem do WhatsApp"
        subtitulo="O botão abre o WhatsApp com este texto pronto para cada cliente"
        acao={
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditando((e) => !e)}>
            <Pencil className="size-3.5" aria-hidden /> {editando ? 'Fechar' : 'Editar texto'}
          </Button>
        }
      >
        {editando ? (
          <div className="flex flex-col gap-2">
            <label htmlFor="mensagem-chame" className="sr-only">
              Texto da mensagem
            </label>
            <textarea
              id="mensagem-chame"
              value={modelo}
              onChange={(e) => salvarModelo(e.target.value)}
              rows={4}
              maxLength={600}
              className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2 text-[13px] text-foreground outline-none focus:border-gold"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Regra>
                Use {'{nome}'}, {'{servico}'}, {'{profissional}'}, {'{com_profissional}'}, {'{tempo}'}, {'{barbearia}'} e {'{link}'}. O texto fica salvo neste aparelho.
              </Regra>
              <button type="button" onClick={() => salvarModelo(MENSAGEM_PADRAO)} className="text-[12px] font-semibold text-muted-foreground hover:text-foreground">
                Voltar ao texto padrão
              </button>
            </div>
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-line-strong bg-surface-3/60 px-3.5 py-3 text-[12.5px] leading-relaxed text-foreground/85">
            {filtrados[0] ? montarMensagem(modelo, filtrados[0], nomeBarbearia) : modelo}
          </p>
        )}
      </Cartao>

      <Regra>
        Costume: o intervalo de sempre entre as visitas do cliente nos últimos 12 meses (sem histórico, vale a média da barbearia). Atrasado: passou do
        costume. Em risco: passou 1,5 vez. Quem já tem horário marcado ou está bloqueado não aparece. Ao abrir o WhatsApp, o contato fica registrado.
      </Regra>
    </div>
  )
}
