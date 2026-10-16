import { useEffect, useRef, useState } from 'react'
import { ExternalLink, KeyRound, LoaderCircle, Store } from 'lucide-react'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { useOnline } from '@/pwa/context'
import { useAuthStore } from '@/store/auth-store'
import { formatarData, mensagemDoCampo } from './plano-rede-format'
import {
  useAssinaturaNaRede,
  useDesvincularUnidade,
  useGerarCodigoDeUnidade,
  type CodigoGerado,
  type UnidadeParaUso,
} from './plano-rede-api'

/** Segundos até o instante ISO (nunca negativo). */
function segundosAte(iso: string, agora: number): number {
  const fim = Date.parse(iso)
  return Number.isNaN(fim) ? 0 : Math.max(0, Math.ceil((fim - agora) / 1000))
}

function formatarContagem(segundos: number): string {
  const m = Math.floor(segundos / 60)
  const s = segundos % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * Cliente na unidade de ORIGEM do plano: escolhe outra unidade da rede e gera
 * um código de uso único para vincular a conta que tem LÁ (cada unidade tem o
 * próprio login). O código vive só no estado deste componente: some ao expirar,
 * ao trocar de unidade, ao gerar outro, ao ocultar, ao sair da conta ou da tela.
 */
export function UsarEmOutraUnidade() {
  const online = useOnline()
  const clienteId = useAuthStore((s) => s.cliente?.id ?? null)
  const { data, isFetching, isFetchedAfterMount, isError, refetch } = useAssinaturaNaRede(!!clienteId)
  // Disponibilidade sempre a desta abertura (pagamento/estorno mudam fora daqui).
  const isLoading = isFetching && !isFetchedAfterMount
  const gerar = useGerarCodigoDeUnidade()
  const desvincular = useDesvincularUnidade()
  const [unidadeId, setUnidadeId] = useState<string | null>(null)
  const unidadeAtualRef = useRef<string | null>(null)
  const [codigo, setCodigo] = useState<CodigoGerado | null>(null)
  const [agora, setAgora] = useState(() => Date.now())
  const [expirou, setExpirou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aDesvincular, setADesvincular] = useState<UnidadeParaUso | null>(null)

  // Trocou de sessão (logout/outro cliente): nada do código anterior permanece.
  useEffect(() => {
    unidadeAtualRef.current = null
    setUnidadeId(null)
    setCodigo(null)
    setErro(null)
    setExpirou(false)
  }, [clienteId])

  // Contagem regressiva; ao chegar a zero o código é apagado da tela e da memória.
  useEffect(() => {
    if (!codigo) return
    const tick = () => {
      const now = Date.now()
      setAgora(now)
      if (segundosAte(codigo.expiraEm, now) === 0) {
        setCodigo(null)
        setExpirou(true)
      }
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [codigo])

  if (!clienteId || isLoading) {
    return isLoading ? (
      <section className="mb-4 flex items-center gap-2 rounded-2xl border border-border bg-surface-2 p-4 text-xs text-muted-foreground">
        <LoaderCircle className="animate-spin" size={15} /> Verificando as unidades da rede…
      </section>
    ) : null
  }
  if (isError) {
    return (
      <section className="mb-4 rounded-2xl border border-border bg-surface-2 p-4 text-xs">
        <p className="text-muted-foreground">Não foi possível consultar o uso do plano em outras unidades.</p>
        <button type="button" onClick={() => refetch()} className="mt-2 font-bold text-gold hover:underline">
          Tentar novamente
        </button>
      </section>
    )
  }
  // Sem outra unidade aceitando o plano: a seção não aparece (barbearia independente incluída).
  if (!data || data.unidades.length === 0) return null

  function escolher(id: string) {
    if (id === unidadeId) return
    setUnidadeId(id)
    unidadeAtualRef.current = id
    // Código emitido para outra unidade não vale aqui: some na hora.
    setCodigo(null)
    setExpirou(false)
    setErro(null)
  }

  function gerarCodigo() {
    if (!unidadeId || gerar.isPending) return
    setCodigo(null)
    setExpirou(false)
    setErro(null)
    gerar.mutate(unidadeId, {
      onSuccess: (novo) => {
        // Resposta para outra unidade (escolha trocada no meio) é descartada.
        if (novo.unidade.id === unidadeAtualRef.current && useAuthStore.getState().cliente?.id === clienteId) setCodigo(novo)
      },
      onError: (e) => setErro(mensagemDoCampo(e, ['unidadeId', 'assinatura'])),
      onSettled: () => gerar.reset(),
    })
  }

  const unidadeEscolhida = data.unidades.find((u) => u.id === unidadeId) ?? null
  const codigoVisivel = codigo && codigo.unidade.id === unidadeId ? codigo : null
  const restantes = codigoVisivel ? segundosAte(codigoVisivel.expiraEm, agora) : 0

  return (
    <section className="mb-4 rounded-2xl border border-border bg-surface-2 p-4">
      <div className="mb-1 flex items-center gap-2">
        <Store size={15} className="text-gold" />
        <h2 className="text-[13.5px] font-bold">Usar o plano em outra unidade</h2>
      </div>
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
        {data.planoNome ? `O ${data.planoNome} também vale nas unidades abaixo. ` : ''}
        O saldo é o mesmo do seu ciclo pago aqui
        {data.fimDoCicloPago ? ` e vale para horários até ${formatarData(data.fimDoCicloPago)}` : ''}.
      </p>

      {!data.disponivel ? (
        <p role="status" className="mt-3 rounded-xl border border-red/30 bg-red/8 p-3 text-xs leading-relaxed text-foreground/85">
          {data.motivo ?? 'No momento seu plano não pode ser usado em outras unidades.'}
        </p>
      ) : (
        <>
          <fieldset className="mt-3 space-y-2">
            <legend className="sr-only">Unidade onde você quer usar o plano</legend>
            {data.unidades.map((u) => (
              <label
                key={u.id}
                className={`block cursor-pointer rounded-xl border p-3 ${unidadeId === u.id ? 'border-gold/60 bg-gold-soft' : 'border-border bg-surface-3/60'}`}
              >
                <div className="flex items-center gap-2.5">
                  <input
                    type="radio"
                    name="unidade-do-plano"
                    value={u.id}
                    checked={unidadeId === u.id}
                    onChange={() => escolher(u.id)}
                    disabled={gerar.isPending}
                  />
                  <span className="flex-1 text-xs font-bold">{u.nome}</span>
                  {u.vinculado && <span className="text-[9.5px] font-bold text-green-soft">VINCULADA</span>}
                </div>
                {u.servicos.length > 0 && (
                  <ul className="mt-1.5 pl-6 text-[10.5px] leading-relaxed text-muted-foreground">
                    {u.servicos.map((s) => (
                      <li key={`${s.servicoOrigemNome}-${s.servicoLocalNome}`}>
                        {s.servicoOrigemNome} → lá: {s.servicoLocalNome}
                      </li>
                    ))}
                  </ul>
                )}
                {u.vinculado && (
                  <button
                    type="button"
                    disabled={desvincular.isPending || !online}
                    onClick={(e) => {
                      e.preventDefault()
                      setADesvincular(u)
                    }}
                    className="mt-1.5 ml-6 text-[10.5px] font-semibold text-red-soft hover:underline disabled:opacity-60"
                  >
                    Desvincular desta unidade
                  </button>
                )}
              </label>
            ))}
          </fieldset>

          {unidadeEscolhida && (
            <p className="mt-3 rounded-xl border border-gold/25 bg-background/40 p-3 text-[11.5px] leading-relaxed text-foreground/85">
              A {unidadeEscolhida.nome} tem login próprio: entre (ou crie sua conta) lá e informe o código em
              “Assinaturas e cartões”. Seus agendamentos não mudam de unidade — para trocar, cancele aqui e agende lá.
            </p>
          )}

          {codigoVisivel ? (
            <div className="mt-3 rounded-xl border border-gold/50 bg-gold-soft p-3.5 text-center">
              <div className="text-[11px] text-muted-foreground">Código para {codigoVisivel.unidade.nome}</div>
              <div
                aria-label="Código de uso único"
                className="my-1.5 font-mono text-2xl font-bold tracking-[0.25em] text-ink-gold select-all"
              >
                {codigoVisivel.codigo}
              </div>
              <div className="text-[11px] text-muted-foreground" aria-live="polite">
                Vale uma vez, por mais {formatarContagem(restantes)}. Não compartilhe.
              </div>
              <div className="mt-2.5 flex flex-wrap justify-center gap-2">
                <a
                  href={codigoVisivel.unidade.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 rounded-lg border border-gold/40 px-2.5 py-1.5 text-[11px] font-bold text-gold hover:bg-gold-soft"
                >
                  Abrir a {codigoVisivel.unidade.nome} <ExternalLink size={12} />
                </a>
                <button
                  type="button"
                  onClick={() => setCodigo(null)}
                  className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground"
                >
                  Ocultar código
                </button>
              </div>
            </div>
          ) : expirou ? (
            <p role="status" className="mt-3 text-[11.5px] text-muted-foreground">
              O código expirou. Gere outro quando estiver pronto para usar.
            </p>
          ) : null}

          {erro && (
            <p role="alert" className="mt-3 rounded-xl border border-red/30 bg-red/8 p-3 text-xs text-red-soft">
              {erro}
            </p>
          )}

          <button
            type="button"
            onClick={gerarCodigo}
            disabled={!unidadeId || gerar.isPending || !online}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-gold py-2.5 text-xs font-bold text-primary-foreground disabled:opacity-60"
          >
            <KeyRound size={14} />
            {gerar.isPending ? 'Gerando código…' : codigoVisivel ? 'Gerar outro código' : 'Gerar código'}
          </button>
          {codigoVisivel && (
            <p className="mt-1.5 text-center text-[10.5px] text-muted-2">Gerar outro invalida o código atual.</p>
          )}
        </>
      )}

      <ConfirmDialog
        open={!!aDesvincular}
        onOpenChange={(aberto) => {
          if (!aberto) setADesvincular(null)
        }}
        title={`Desvincular a ${aDesvincular?.nome ?? ''}?`}
        description="Seu plano deixa de valer nessa unidade. Horários já marcados lá seguem as regras de cancelamento da unidade. Para voltar a usar, será preciso gerar um novo código."
        confirmLabel="Desvincular"
        onConfirm={() => {
          if (!aDesvincular) return
          const alvo = aDesvincular
          setErro(null)
          desvincular.mutate(alvo.id, {
            onSuccess: () => {
              setCodigo((atual) => atual?.unidade.id === alvo.id ? null : atual)
              setADesvincular(null)
            },
            onError: (e) => setErro(mensagemDoCampo(e, ['unidadeId'])),
          })
        }}
      />
    </section>
  )
}
