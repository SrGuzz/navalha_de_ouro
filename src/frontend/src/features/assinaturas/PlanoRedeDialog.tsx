import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { LoaderCircle } from 'lucide-react'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { mensagemDoCampo } from '@/features/rede/plano-rede-format'
import {
  usePlanoNaRede,
  useSalvarPlanoNaRede,
  type MapeamentoServico,
  type PlanoNaRede,
} from '@/features/rede/plano-rede-api'
import type { PlanoAssinatura } from '@/types/domain'

/** unidadeId → servicoOrigemId → serviços locais escolhidos. */
type Escolhas = Record<string, Record<string, string[]>>

/** Ligação salva que não pode mais valer (o servidor recusa reenviá-la). */
interface Indisponivel {
  mapeamento: MapeamentoServico
  descricao: string
}

const chave = (m: MapeamentoServico) => `${m.unidadeId}|${m.servicoOrigemId}|${m.servicoLocalId}`

/**
 * Ligações que a tela não consegue oferecer como escolha: unidade fora da
 * lista, serviço que saiu do plano, serviço local excluído ou inativado. Elas
 * são mostradas e saem no próximo salvamento, sempre com confirmação.
 */
function indisponiveisDe(dados: PlanoNaRede): Indisponivel[] {
  return dados.mapeamentos.flatMap((m) => {
    const unidade = dados.unidades.find((u) => u.id === m.unidadeId)
    const origem = dados.servicosDoPlano.find((s) => s.id === m.servicoOrigemId)
    const local = unidade?.servicos.find((s) => s.id === m.servicoLocalId)
    const motivo = !unidade
      ? 'a unidade não está mais disponível na rede'
      : !origem
        ? 'o serviço saiu deste plano'
        : !local
          ? 'serviço da unidade excluído'
          : !local.ativo
            ? 'serviço da unidade inativo'
            : null
    if (!motivo) return []
    const descricao = `${unidade?.nome ?? 'Unidade fora da rede'}: ${origem?.nome ?? 'serviço antigo do plano'} → ${local?.nome ?? 'serviço indisponível'} (${motivo})`
    return [{ mapeamento: m, descricao }]
  })
}

function escolhasDe(dados: PlanoNaRede, indisponiveis: Indisponivel[]): Escolhas {
  const fora = new Set(indisponiveis.map((i) => chave(i.mapeamento)))
  const escolhas: Escolhas = {}
  for (const m of dados.mapeamentos) {
    if (fora.has(chave(m))) continue
    const daUnidade = (escolhas[m.unidadeId] ??= {})
    ;(daUnidade[m.servicoOrigemId] ??= []).push(m.servicoLocalId)
  }
  return escolhas
}

function mapeamentosDe(escolhas: Escolhas): MapeamentoServico[] {
  return Object.entries(escolhas).flatMap(([unidadeId, porServico]) =>
    Object.entries(porServico).flatMap(([servicoOrigemId, locais]) =>
      locais.map((servicoLocalId) => ({
        unidadeId,
        servicoOrigemId,
        servicoLocalId,
      })),
    ),
  )
}

/**
 * Dono da unidade de ORIGEM: em quais unidades da mesma rede este plano vale e
 * qual serviço local corresponde a cada serviço do plano. Nada é deduzido por
 * nome: tudo começa desmarcado e o dono escolhe. Duração, profissionais e
 * disponibilidade continuam os de cada unidade. O servidor valida a rede.
 */
export function PlanoRedeDialog({
  open,
  onOpenChange,
  plano,
  returnFocusRef,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  plano: PlanoAssinatura | null
  returnFocusRef: { current: HTMLButtonElement | null }
}) {
  const { data, isLoading, isError, refetch } = usePlanoNaRede(plano?.id, open)
  const salvar = useSalvarPlanoNaRede()
  const [escolhas, setEscolhas] = useState<Escolhas>({})
  const [erro, setErro] = useState<string | null>(null)
  /** Perdas a confirmar e a lista exata que será enviada depois da confirmação. */
  const [impacto, setImpacto] = useState<{
    perdas: string[]
    mapeamentos: MapeamentoServico[]
  } | null>(null)
  const indisponiveis = data ? indisponiveisDe(data) : []

  useEffect(() => {
    if (open && data) setEscolhas(escolhasDe(data, indisponiveisDe(data)))
    if (!open) {
      setErro(null)
      setImpacto(null)
    }
  }, [open, data])

  function alternar(unidadeId: string, servicoOrigemId: string, servicoLocalId: string) {
    setErro(null)
    setEscolhas((atual) => {
      const daUnidade = { ...(atual[unidadeId] ?? {}) }
      const locais = daUnidade[servicoOrigemId] ?? []
      daUnidade[servicoOrigemId] = locais.includes(servicoLocalId)
        ? locais.filter((id) => id !== servicoLocalId)
        : [...locais, servicoLocalId]
      return { ...atual, [unidadeId]: daUnidade }
    })
  }

  function enviar(mapeamentos: MapeamentoServico[]) {
    if (!plano) return
    setImpacto(null)
    setErro(null)
    salvar.mutate(
      { planoId: plano.id, mapeamentos },
      {
        onSuccess: () => {
          toast.success('Unidades do plano atualizadas')
          onOpenChange(false)
        },
        onError: (e) => setErro(mensagemDoCampo(e, ['mapeamentos'])),
      },
    )
  }

  /**
   * Nenhuma perda passa sem confirmação: ligações indisponíveis que vão sair e
   * serviços tirados de unidades com clientes vinculados.
   */
  function confirmarOuEnviar(mapeamentos: MapeamentoServico[]) {
    if (!data) return
    const novos = new Set(mapeamentos.map(chave))
    const foraDaTela = new Set(indisponiveis.map((i) => chave(i.mapeamento)))
    const perdas = [
      ...indisponiveis.map((i) => {
        const clientes = data.unidades.find((u) => u.id === i.mapeamento.unidadeId)?.vinculosAtivos
        return `Ligação indisponível retirada — ${i.descricao}${clientes ? ` · ${clientes} cliente(s) vinculado(s)` : ''}`
      }),
      ...data.unidades
        .filter((u) => u.vinculosAtivos > 0)
        .filter((u) =>
          data.mapeamentos.some((m) => m.unidadeId === u.id && !novos.has(chave(m)) && !foraDaTela.has(chave(m))),
        )
        .map((u) => `${u.nome}: serviços retirados com ${u.vinculosAtivos} cliente(s) vinculado(s)`),
    ]
    if (mapeamentos.length === 0)
      perdas.unshift(
        'O plano deixa de valer em todas as unidades da rede, inclusive ligações antigas que não aparecem aqui.',
      )
    if (perdas.length > 0) setImpacto({ perdas, mapeamentos })
    else if (mapeamentos.length === 0) tirarDeTodas()
    else enviar(mapeamentos)
  }

  /** PUT [] — tira o plano de todas as unidades, inclusive ligações que a tela não lista. */
  function tirarDeTodas() {
    if (!data) return
    setImpacto({
      perdas: [
        'O plano deixa de valer em todas as unidades da rede, inclusive ligações antigas que não aparecem aqui.',
        ...data.unidades
          .filter((u) => u.vinculosAtivos > 0)
          .map((u) => `${u.nome}: ${u.vinculosAtivos} cliente(s) vinculado(s)`),
      ],
      mapeamentos: [],
    })
  }

  const servicosDoPlano = data?.servicosDoPlano ?? []
  // PUT [] também limpa ligações de unidades que já não vêm no GET.
  const podeSalvar = !!data?.rede && !isLoading && !isError

  return (
    <Dialog open={open} onOpenChange={(v) => !salvar.isPending && onOpenChange(v)}>
      <DialogContent
        className="max-h-[88vh] overflow-y-auto sm:max-w-[560px]"
        onCloseAutoFocus={(event) => {
          if (returnFocusRef.current) {
            event.preventDefault()
            returnFocusRef.current.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Unidades da rede — {plano?.nome}</DialogTitle>
          <DialogDescription>
            Escolha, em cada unidade, o serviço de lá que corresponde a cada serviço do plano. A cobrança continua aqui;
            duração, profissionais e horários são os da unidade.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> Carregando unidades…
          </div>
        ) : isError ? (
          <div className="py-4 text-xs">
            <p className="text-muted-foreground">Não foi possível carregar as unidades da rede.</p>
            <button type="button" onClick={() => refetch()} className="mt-2 font-bold text-gold hover:underline">
              Tentar novamente
            </button>
          </div>
        ) : !data?.rede ? (
          <p className="py-4 text-[12.5px] text-muted-foreground">Esta barbearia não faz parte de uma rede.</p>
        ) : data.unidades.length === 0 ? (
          <p className="py-4 text-[12.5px] text-muted-foreground">
            Não há outra unidade ativa na rede {data.rede.nome}.
          </p>
        ) : servicosDoPlano.length === 0 ? (
          <p className="py-4 text-[12.5px] text-muted-foreground">
            Inclua serviços no plano antes de liberar outras unidades.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {data.unidades.map((u) => {
              const daUnidade = escolhas[u.id] ?? {}
              const usados = new Map<string, string>()
              for (const [origemId, locais] of Object.entries(daUnidade))
                for (const l of locais) usados.set(l, origemId)
              const liberada = Object.values(daUnidade).some((l) => l.length > 0)
              return (
                <section
                  key={u.id}
                  className="rounded-xl border border-border bg-surface-2 p-3.5"
                  aria-label={`Unidade ${u.nome}`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="text-[13.5px] font-bold">{u.nome}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {liberada ? 'Aceita o plano' : 'Não aceita'}
                      {u.vinculosAtivos > 0 && ` · ${u.vinculosAtivos} cliente(s) vinculado(s)`}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {servicosDoPlano.map((so) => {
                      const escolhidos = daUnidade[so.id] ?? []
                      // Inativo não é oferecido; se já estava ligado, aparece em "indisponíveis".
                      const opcoes = u.servicos.filter((s) => s.ativo)
                      return (
                        <div key={so.id}>
                          <div className="mb-1 text-[11.5px] font-semibold text-foreground/85">{so.nome} →</div>
                          {plano?.servicosIncluidos.some(
                            (item) =>
                              item.servicoId === so.id && item.professionalRule && item.professionalRule.mode !== 'any',
                          ) && (
                            <p className="mb-2 text-xs text-muted-foreground">
                              Benefícios com regras de profissionais não podem ser usados em outras unidades nesta
                              versão. Ligações existentes podem ser mantidas ou removidas; novas ligações estão
                              bloqueadas.
                            </p>
                          )}
                          {opcoes.length === 0 ? (
                            <p className="text-[11px] text-muted-2">Nenhum serviço ativo nesta unidade.</p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {opcoes.map((s) => {
                                const marcado = escolhidos.includes(s.id)
                                const emOutro = !marcado && usados.has(s.id)
                                const regraRestrita = plano?.servicosIncluidos.some(
                                  (item) =>
                                    item.servicoId === so.id &&
                                    item.professionalRule &&
                                    item.professionalRule.mode !== 'any',
                                )
                                const legado = data.mapeamentos.some(
                                  (m) =>
                                    m.unidadeId === u.id && m.servicoOrigemId === so.id && m.servicoLocalId === s.id,
                                )
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    aria-pressed={marcado}
                                    disabled={emOutro || salvar.isPending || (!!regraRestrita && !legado)}
                                    title={emOutro ? 'Já ligado a outro serviço do plano' : undefined}
                                    onClick={() => alternar(u.id, so.id, s.id)}
                                    className={cn(
                                      'rounded-full border px-2.5 py-1 text-[11.5px] disabled:opacity-45',
                                      marcado
                                        ? 'border-gold bg-gold-soft font-semibold text-ink-gold'
                                        : 'border-border text-muted-foreground hover:border-gold',
                                    )}
                                  >
                                    {s.nome} · {s.duracaoMin} min
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )
            })}
            <p className="text-[11px] leading-relaxed text-muted-2">
              Sem nenhum serviço marcado, a unidade não aceita o plano. Para mudar um horário de unidade, o cliente
              cancela e agenda de novo lá.
            </p>
          </div>
        )}

        {indisponiveis.length > 0 && (
          <section aria-label="Ligações indisponíveis" className="rounded-xl border border-red/30 bg-red/8 p-3 text-xs">
            <div className="font-semibold text-red-soft">Ligações indisponíveis — saem ao salvar</div>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-foreground/80">
              {indisponiveis.map((i) => (
                <li key={chave(i.mapeamento)}>{i.descricao}</li>
              ))}
            </ul>
          </section>
        )}

        {erro && (
          <p role="alert" className="rounded-lg border border-red/30 bg-red/8 p-2.5 text-xs text-red-soft">
            {erro}
          </p>
        )}

        <DialogFooter className="mt-1 flex-wrap">
          {!!data?.rede && !isLoading && !isError && (
            <Button
              type="button"
              variant="outline"
              className="sm:mr-auto"
              onClick={tirarDeTodas}
              disabled={salvar.isPending}
            >
              Tirar de todas as unidades
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={salvar.isPending}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={() => confirmarOuEnviar(mapeamentosDe(escolhas))}
            disabled={!podeSalvar || salvar.isPending}
          >
            {salvar.isPending ? 'Salvando…' : 'Salvar unidades'}
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={!!impacto}
          onOpenChange={(v) => !v && setImpacto(null)}
          title="Confirmar o que sai do plano?"
          description="Novos usos e códigos param no que for retirado. Os vínculos continuam, horários já reservados são mantidos e não há ressarcimento automático."
          confirmLabel="Retirar mesmo assim"
          onConfirm={() => impacto && enviar(impacto.mapeamentos)}
        >
          <ul aria-label="O que será retirado" className="list-disc space-y-1 pl-4 text-xs text-foreground/85">
            {(impacto?.perdas ?? []).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </ConfirmDialog>
      </DialogContent>
    </Dialog>
  )
}
