import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { QueryError } from '@/components/shared/QueryError'
import { mensagemErro } from '@/lib/http'
import {
  copyMatrixSettings, grantConsolidatedAccess, listConsolidatedAccess, revokeConsolidatedAccess,
  type CopiaDeConfiguracoes, type CopiaUnidade, type GrupoDeConfiguracao, type OrganizationDetail, type ValorDeConfiguracao,
} from './api'

const GRUPOS: { id: GrupoDeConfiguracao; nome: string; desc: string }[] = [
  { id: 'agendamento', nome: 'Regras de agendamento', desc: 'Intervalo, antecedência, janela, cancelamento, remarcação e exigências.' },
  { id: 'lembrete', nome: 'Lembrete pelo WhatsApp', desc: 'Quanto tempo antes do horário sai o lembrete.' },
  { id: 'faltas', nome: 'Proteção contra faltas', desc: 'Sinal obrigatório, faltas para sinal e bloqueio, cancelamento tardio.' },
  { id: 'fidelidade', nome: 'Fidelidade', desc: 'Programa ligado ou não e selos do cartão.' },
]

const sim = (v: ValorDeConfiguracao) => (v ? 'Sim' : 'Não')
const minutos = (v: ValorDeConfiguracao) => {
  const n = Number(v)
  if (n === 0) return 'Sem mínimo'
  if (n < 60) return `${n} min`
  if (n >= 1440 && n % 1440 === 0) return n === 1440 ? '1 dia' : `${n / 1440} dias`
  return `${n / 60}h`
}

/** Rótulo e formato de cada campo copiável, como a tela de Configurações mostra. */
const CAMPOS: Record<string, { rotulo: string; valor: (v: ValorDeConfiguracao) => string }> = {
  minAdvanceMinutes: { rotulo: 'Antecedência mínima', valor: minutos },
  maxAdvanceDays: { rotulo: 'Agenda aberta até', valor: (v) => `${v} ${v === 1 ? 'dia' : 'dias'}` },
  slotMinutes: { rotulo: 'Intervalo dos horários', valor: (v) => `${v} min` },
  allowCancellation: { rotulo: 'Cliente pode cancelar', valor: sim },
  cancellationLimitHours: { rotulo: 'Prazo para cancelar', valor: (v) => `${v}h antes` },
  allowReschedule: { rotulo: 'Cliente pode remarcar', valor: sim },
  allowNoPreference: { rotulo: 'Agendar sem escolher profissional', valor: sim },
  requireVerifiedPhone: { rotulo: 'Exigir telefone confirmado', valor: sim },
  reminderLeadMinutes: { rotulo: 'Lembrete pelo WhatsApp', valor: (v) => `${minutos(v)} antes` },
  sinalObrigatorio: {
    rotulo: 'Sinal obrigatório',
    valor: (v) => ({ nao: 'Ninguém', todos: 'Todos os clientes', faltosos: 'Quem já faltou' })[String(v)] ?? String(v),
  },
  faltasParaSinal: { rotulo: 'Faltas para exigir sinal', valor: (v) => String(v) },
  faltasParaBloqueio: { rotulo: 'Faltas para bloquear', valor: (v) => (v == null ? 'Não bloqueia' : String(v)) },
  cancelamentoTardio: {
    rotulo: 'Cancelamento depois do prazo',
    valor: (v) => ({ bloquear: 'Recusado', reter_sinal: 'Permitido, retendo o sinal' })[String(v)] ?? String(v),
  },
  fidelidadeAtiva: { rotulo: 'Fidelidade ligada', valor: sim },
  fidelidadeMeta: { rotulo: 'Selos do cartão', valor: (v) => String(v) },
}
const rotulo = (campo: string) => CAMPOS[campo]?.rotulo ?? campo
const valor = (campo: string, v: ValorDeConfiguracao) => (CAMPOS[campo] ? CAMPOS[campo].valor(v) : String(v ?? '—'))

const SITUACAO: Record<CopiaUnidade['resultado'], { texto: string; classe: string }> = {
  diferencas: { texto: 'Vai mudar', classe: 'bg-gold/10 text-gold' },
  igual: { texto: 'Já igual à matriz', classe: 'bg-surface-3 text-muted-foreground' },
  aplicado: { texto: 'Copiado', classe: 'bg-green/12 text-green-soft' },
  sem_mudancas: { texto: 'Nada a mudar', classe: 'bg-surface-3 text-muted-foreground' },
  pulado: { texto: 'Não copiado', classe: 'bg-amber/12 text-amber' },
}
/** Na prévia, "pulado" = há diferença, mas nenhum campo poderá ser copiado. */
const situacao = (u: CopiaUnidade, previa: boolean) =>
  previa && u.resultado === 'pulado' ? { ...SITUACAO.pulado, texto: 'Não será copiado' } : SITUACAO[u.resultado]

const unidadesTxt = (n: number) => `${n} ${n === 1 ? 'unidade' : 'unidades'}`

/** Frase curta anunciada ao leitor de tela quando a prévia ou o resultado chegam. */
function resumo(dados: CopiaDeConfiguracoes): string {
  const conta = (r: CopiaUnidade['resultado']) => dados.unidades.filter((u) => u.resultado === r).length
  if (dados.previa) return `Diferenças prontas: ${conta('diferencas')} de ${unidadesTxt(dados.unidades.length)} vão mudar.`
  return `Cópia concluída: ${conta('aplicado')} copiada(s), ${conta('sem_mudancas')} sem mudanças, ${conta('pulado')} não copiada(s).`
}

/** Mesma seleção = mesma chave (a ordem dos cliques não importa). */
const chaveDe = (grupos: string[], unidades: string[]) => `${[...grupos].sort().join(',')}|${[...unidades].sort().join(',')}`

type Pedido = { grupos: GrupoDeConfiguracao[]; unidades: string[] }
type Confirmacao = Pedido & { versao: string; descricao: string }

/**
 * Copia grupos de configurações da matriz para unidades escolhidas, sempre
 * depois de ver as diferenças. É cópia, não herança: a unidade pode mudar depois.
 */
export function CopiarConfiguracoes({ org }: { org: OrganizationDetail }) {
  const [grupos, setGrupos] = useState<Set<GrupoDeConfiguracao>>(new Set())
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set())
  /** O que a pessoa está confirmando: a seleção, a versão e o texto da prévia vista. */
  const [confirmando, setConfirmando] = useState<Confirmacao | null>(null)
  const [resultado, setResultado] = useState<CopiaDeConfiguracoes | null>(null)

  const filiais = org.unidadesLista.filter((u) => !u.matriz)
  // Unidade que saiu da rede deixa de contar, mesmo se estava marcada.
  const unidades = filiais.filter((u) => marcadas.has(u.id)).map((u) => u.id)
  const gruposLista = GRUPOS.filter((g) => grupos.has(g.id)).map((g) => g.id)
  const chave = chaveDe(gruposLista, unidades)

  const previa = useMutation({
    mutationFn: (p: Pedido) => copyMatrixSettings(org.id, { ...p, previa: true }),
    meta: { erroTratado: true },
  })
  const copiar = useMutation({
    mutationFn: ({ grupos, unidades, versao }: Confirmacao) => copyMatrixSettings(org.id, { grupos, unidades, previa: false, versao }),
    onSuccess: (dados) => {
      const copiadas = dados.unidades.filter((u) => u.resultado === 'aplicado').length
      toast.success(copiadas === 0 ? 'Nenhuma unidade precisou mudar.' : `Configurações copiadas para ${unidadesTxt(copiadas)}.`)
      setResultado(dados)
      setConfirmando(null)
      // Os valores mudaram: a prévia antiga não vale mais.
      previa.reset()
    },
    // Matriz mudou desde a prévia, ou cópia interrompida (parte das unidades
    // pode já ter recebido): só segue com uma prévia nova.
    onError: () => previa.reset(),
    meta: { erroTratado: true },
  })

  // A prévia só vale para a seleção que a gerou (e chegou depois de mudar algo, não aparece).
  const mesmaSelecao = !!previa.variables && chaveDe(previa.variables.grupos, previa.variables.unidades) === chave
  // Trocar a matriz também invalida: os valores de origem são outros.
  const previaAtual = previa.data && mesmaSelecao && previa.data.matriz.id === org.matrizId ? previa.data : null
  const previaErro = previa.isError && mesmaSelecao
  const algoMuda = previaAtual?.unidades.some((u) => u.resultado === 'diferencas') ?? false
  const podeVer = gruposLista.length > 0 && unidades.length > 0 && !previa.isPending
  const semMatriz = !org.matrizId
  const desativada = org.status !== 'active'

  function alternar<T>(conjunto: Set<T>, item: T, setter: (s: Set<T>) => void) {
    const novo = new Set(conjunto)
    if (novo.has(item)) novo.delete(item)
    else novo.add(item)
    setter(novo)
    setResultado(null)
  }

  return (
    <section aria-labelledby="copiar-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
      <h2 id="copiar-titulo" className="mb-1 text-[11.5px] tracking-wide text-muted-2 uppercase">Copiar configurações da matriz</h2>
      <p className="mb-3 text-[12px] text-muted-foreground">
        Copia os valores atuais de {org.matrizNome ?? 'a matriz'} para as unidades escolhidas. Depois, cada unidade pode alterar as próprias. Pagamento, aparência, horários e serviços não são copiados.
      </p>

      {semMatriz ? (
        <p className="text-[13px] text-muted-foreground">Escolha a matriz da rede para copiar as configurações dela.</p>
      ) : filiais.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">A rede ainda não tem outras unidades além da matriz.</p>
      ) : desativada ? (
        <p className="text-[13px] text-muted-foreground">Reative a rede para copiar as configurações.</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <fieldset>
              <legend className="mb-1.5 text-[12px] font-semibold text-ink">O que copiar</legend>
              <div className="space-y-1.5">
                {GRUPOS.map((g) => (
                  <label key={g.id} className="flex cursor-pointer items-start gap-2 text-[13px]">
                    <input type="checkbox" className="mt-1" checked={grupos.has(g.id)} onChange={() => alternar(grupos, g.id, setGrupos)} />
                    <span>
                      {g.nome}
                      <span className="block text-[11.5px] text-muted-2">{g.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1.5 text-[12px] font-semibold text-ink">Para quais unidades</legend>
              <div className="space-y-1.5">
                {filiais.map((u) => (
                  <label key={u.id} className="flex cursor-pointer items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={marcadas.has(u.id)} onChange={() => alternar(marcadas, u.id, setMarcadas)} />
                    {u.nome}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!podeVer}
              aria-busy={previa.isPending || undefined}
              onClick={() => { setResultado(null); previa.mutate({ grupos: gruposLista, unidades }) }}
            >
              Ver diferenças
            </Button>
            <Button
              size="sm"
              disabled={!algoMuda || copiar.isPending}
              onClick={() => {
                if (!previaAtual || !previa.variables) return
                copiar.reset()
                const mudam = previaAtual.unidades.filter((u) => u.resultado === 'diferencas').length
                setConfirmando({
                  ...previa.variables,
                  versao: previaAtual.versao,
                  descricao: `${mudam} de ${unidadesTxt(previaAtual.unidades.length)} vão receber os valores de ${previaAtual.matriz.nome}, como mostra a lista de diferenças. Os lembretes já agendados não mudam.`,
                })
              }}
            >
              Copiar
            </Button>
          </div>
          {!previaAtual && !resultado && podeVer && (
            <p className="mt-2 text-[11.5px] text-muted-2">Veja as diferenças antes de copiar.</p>
          )}
          {previaErro && <p role="alert" className="mt-2 text-[12px] text-red-soft">{mensagemErro(previa.error)}</p>}

          {previaAtual && <ListaPorUnidade titulo="Diferenças" dados={previaAtual} />}
          {resultado && <ListaPorUnidade titulo="Resultado" dados={resultado} />}
        </>
      )}
      {/* Sempre montada, para o leitor de tela anunciar quando a prévia ou o resultado chegam. */}
      <p role="status" className="sr-only">{resultado ? resumo(resultado) : previaAtual ? resumo(previaAtual) : ''}</p>

      <ConfirmDialog
        open={confirmando !== null}
        onOpenChange={(aberto) => { if (!aberto) setConfirmando(null) }}
        title="Copiar as configurações da matriz?"
        description={confirmando?.descricao ?? ''}
        confirmLabel="Copiar"
        destructive={false}
        pending={copiar.isPending}
        closeOnConfirm={false}
        onConfirm={() => {
          // Confirma exatamente a prévia vista (seleção + versão); depois de um erro, só com prévia nova.
          if (confirmando && !copiar.isError) copiar.mutate(confirmando)
        }}
      >
        {copiar.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(copiar.error)}</p>}
      </ConfirmDialog>
    </section>
  )
}

function ListaPorUnidade({ titulo, dados }: { titulo: string; dados: CopiaDeConfiguracoes }) {
  return (
    <div className="mt-4">
      <h3 className="mb-2 text-[12px] font-semibold text-ink">{titulo}</h3>
      <ul className="space-y-2.5">
        {dados.unidades.map((u) => (
          <li key={u.id} aria-label={u.nome} className="rounded-lg border border-border/70 p-3">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="font-semibold text-ink">{u.nome}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${situacao(u, dados.previa).classe}`}>{situacao(u, dados.previa).texto}</span>
            </div>
            {u.mudancas.length > 0 && (
              <ul className="space-y-0.5 text-[12.5px]">
                {u.mudancas.map((m) => (
                  <li key={m.campo}>
                    <span className="text-muted-foreground">{rotulo(m.campo)}:</span>{' '}
                    <span className="line-through decoration-muted-2">{valor(m.campo, m.de)}</span> → <span className="font-semibold text-ink">{valor(m.campo, m.para)}</span>
                  </li>
                ))}
              </ul>
            )}
            {u.pulados.map((p) => (
              <p key={p.campo} className="mt-1 text-[12px] text-amber">
                {rotulo(p.campo)}: {p.motivo}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Donos da matriz que podem ver o relatório consolidado da rede (em /admin/rede, no endereço da matriz). */
export function AcessosAoConsolidado({ org }: { org: OrganizationDetail }) {
  const qc = useQueryClient()
  const chave = ['platform', 'organization', org.id, 'acessos-consolidado'] as const
  // Busca mesmo sem matriz: concessões antigas continuam visíveis e podem ser retiradas.
  const acessos = useQuery({ queryKey: chave, queryFn: () => listConsolidatedAccess(org.id) })
  const [revogando, setRevogando] = useState<{ userId: string; nome: string } | null>(null)

  const conceder = useMutation({
    mutationFn: (userId: string) => grantConsolidatedAccess(org.id, userId),
    onSuccess: (dados) => {
      toast.success('Acesso ao consolidado liberado.')
      qc.setQueryData(chave, dados)
    },
    meta: { erroTratado: true },
  })
  const revogar = useMutation({
    mutationFn: (userId: string) => revokeConsolidatedAccess(org.id, userId),
    onSuccess: () => {
      toast.success('Acesso ao consolidado retirado.')
      setRevogando(null)
      qc.invalidateQueries({ queryKey: chave })
    },
    meta: { erroTratado: true },
  })
  const ocupado = conceder.isPending || revogar.isPending

  return (
    <section aria-labelledby="consolidado-titulo" className="rounded-xl border border-border bg-surface-2 p-4">
      <h2 id="consolidado-titulo" className="mb-1 text-[11.5px] tracking-wide text-muted-2 uppercase">Relatório consolidado</h2>
      <p className="mb-3 text-[12px] text-muted-foreground">
        Quem tem acesso vê, no painel da matriz, os números de todas as unidades lado a lado (Rede, no menu). Só vale para donos ativos da matriz atual.
      </p>
      {!org.matrizId && <p className="mb-2 text-[13px] text-muted-foreground">Escolha a matriz da rede para liberar o consolidado.</p>}
      {acessos.isError ? (
        <QueryError error={acessos.error} onRetry={() => acessos.refetch()} />
      ) : acessos.isLoading || !acessos.data ? (
        <p className="text-[13px] text-muted-foreground">Carregando…</p>
      ) : acessos.data.donos.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          {org.matrizId ? 'A matriz não tem dono ativo na equipe e não há acessos concedidos.' : 'Nenhum acesso concedido.'}
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {acessos.data.donos.map((d) => {
            const desde = d.concedidoEm ? ` desde ${format(parseISO(d.concedidoEm), 'dd/MM/yyyy')}` : ''
            const situacao = !d.ativo ? 'sem acesso' : d.elegivel ? `com acesso${desde}` : `acesso concedido${desde}, sem efeito agora`
            return (
              <li key={d.userId} aria-label={d.nome} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 text-[13px]">
                  <div className="font-semibold text-ink">
                    {d.nome}
                    {d.ativo && !d.elegivel && <span className="ml-2 rounded-full bg-amber/12 px-2 py-0.5 text-[11px] font-semibold text-amber">Indisponível</span>}
                  </div>
                  <div className="truncate text-[12px] text-muted-foreground">{d.email} · {situacao}</div>
                  {!d.elegivel && d.motivo && <p className="mt-0.5 text-[12px] text-amber">{d.motivo}</p>}
                  {d.ativo && !d.elegivel && (
                    <p className="mt-0.5 text-[11.5px] text-muted-2">
                      A concessão continua cadastrada e volta a valer sozinha se a pessoa voltar a se encaixar (dona ativa da matriz atual, rede ativa), até ser retirada.
                    </p>
                  )}
                </div>
                {d.ativo ? (
                  // Qualquer concessão ativa pode ser retirada, mesmo sem efeito agora.
                  <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => { revogar.reset(); setRevogando({ userId: d.userId, nome: d.nome }) }} aria-label={`Retirar acesso de ${d.nome}`}>
                    Retirar acesso
                  </Button>
                ) : d.elegivel ? (
                  <Button size="sm" variant="outline" disabled={ocupado} onClick={() => conceder.mutate(d.userId)} aria-label={`Liberar acesso para ${d.nome}`}>
                    Liberar acesso
                  </Button>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
      {conceder.isError && <p role="alert" className="mt-2 text-[12px] text-red-soft">{mensagemErro(conceder.error)}</p>}

      <ConfirmDialog
        open={revogando !== null}
        onOpenChange={(aberto) => { if (!aberto) setRevogando(null) }}
        title="Retirar o acesso ao consolidado?"
        description={revogando ? `${revogando.nome} deixa de ver o relatório da rede na hora. O painel da matriz continua igual.` : ''}
        confirmLabel="Retirar acesso"
        pending={revogar.isPending}
        closeOnConfirm={false}
        onConfirm={() => { if (revogando) revogar.mutate(revogando.userId) }}
      >
        {revogar.isError && <p role="alert" className="text-[12px] text-red-soft">{mensagemErro(revogar.error)}</p>}
      </ConfirmDialog>
    </section>
  )
}
