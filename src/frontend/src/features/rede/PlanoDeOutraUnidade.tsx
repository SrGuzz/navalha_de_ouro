import { useEffect, useState } from 'react'
import { Link2, LoaderCircle } from 'lucide-react'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { ApiError } from '@/lib/http'
import { useOnline } from '@/pwa/context'
import { useAuthStore } from '@/store/auth-store'
import { formatarData, mensagemDoCampo } from './plano-rede-format'
import {
  useDesfazerVinculoDeRede,
  useUsarCodigoDeUnidade,
  useVinculoDeRede,
  type VinculoDeRede,
} from './plano-rede-api'

/** Saldo mínimo do benefício: só números deste ciclo pago, sem histórico da origem. */
export function SaldoDoVinculo({ vinculo }: { vinculo: VinculoDeRede }) {
  const ativo = vinculo.status === 'ativo'
  return (
    <div className="rounded-xl border border-gold/25 bg-gold-soft p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-display text-base text-ink-gold">{vinculo.planoNome}</div>
          <div className="text-[11px] text-muted-foreground">Plano da unidade {vinculo.origemNome}</div>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${ativo ? 'bg-green/10 text-green-soft' : 'bg-red/10 text-red-soft'}`}
        >
          {ativo ? 'ativo' : 'bloqueado'}
        </span>
      </div>
      {!ativo && (
        <p role="status" className="mt-2 text-xs leading-relaxed text-red-soft">
          {vinculo.motivo ?? 'O plano não pode ser usado nesta unidade no momento.'}
        </p>
      )}
      {vinculo.fimDoCicloPago && (
        <div className="mt-2 flex justify-between text-xs">
          <span className="text-muted-foreground">Vale para horários até</span>
          <span className="font-semibold">{formatarData(vinculo.fimDoCicloPago)}</span>
        </div>
      )}
      {ativo && vinculo.servicos.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-gold/20 pt-2 text-xs">
          {vinculo.servicos.map((s) => (
            <li key={s.servicoId} className="flex justify-between gap-2">
              <span className="text-foreground/85">{s.servicoNome}</span>
              <span className="font-semibold">
                {s.ilimitado ? 'Ilimitado' : `${s.restantes ?? 0} de ${s.limite ?? 0} disponível(is)`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * Cliente autenticado numa unidade da rede que não vendeu o plano: informa o
 * código gerado na unidade de origem para vincular ESTA conta. O código digitado
 * fica só no estado do campo e é apagado ao enviar com sucesso, ao bater o
 * limite de tentativas, ao trocar de sessão e ao sair da tela.
 */
export function PlanoDeOutraUnidade() {
  const online = useOnline()
  const clienteId = useAuthStore((s) => s.cliente?.id ?? null)
  const { data, isFetching, isFetchedAfterMount, isError, refetch } = useVinculoDeRede(!!clienteId)
  // Só vale o que o servidor respondeu depois de abrir a tela: um saldo antigo
  // (vínculo revogado, estorno, ciclo encerrado) nunca aparece nem por um instante.
  const isLoading = isFetching && !isFetchedAfterMount
  const usar = useUsarCodigoDeUnidade()
  const desfazer = useDesfazerVinculoDeRede()
  const [codigo, setCodigo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [confirmarDesfazer, setConfirmarDesfazer] = useState(false)

  useEffect(() => {
    setCodigo('')
    setErro(null)
  }, [clienteId])

  if (!clienteId) return null
  if (isLoading) {
    return (
      <section className="mb-4 flex items-center gap-2 rounded-2xl border border-border bg-surface-2 p-4 text-xs text-muted-foreground">
        <LoaderCircle className="animate-spin" size={15} /> Verificando plano de outra unidade…
      </section>
    )
  }
  if (isError) {
    return (
      <section className="mb-4 rounded-2xl border border-border bg-surface-2 p-4 text-xs">
        <p className="text-muted-foreground">Não foi possível consultar o plano de outra unidade.</p>
        <button type="button" onClick={() => refetch()} className="mt-2 font-bold text-gold hover:underline">
          Tentar novamente
        </button>
      </section>
    )
  }
  if (!data) return null
  // Sem vínculo e sem possibilidade de vincular (ex.: unidade fora de rede): nada a mostrar.
  if (!data.vinculo && !data.podeVincular && !data.motivo) return null

  function enviar(event: React.FormEvent) {
    event.preventDefault()
    const limpo = codigo.trim()
    if (!limpo || usar.isPending) return
    setErro(null)
    usar.mutate(limpo, {
      onSuccess: () => setCodigo(''),
      onError: (e) => {
        setErro(mensagemDoCampo(e, ['codigo', 'plano']))
        // Bloqueado por tentativas: o campo é limpo para não reenviar o mesmo.
        if (e instanceof ApiError && e.status === 429) setCodigo('')
      },
      onSettled: () => usar.reset(),
    })
  }

  return (
    <section className="mb-4 rounded-2xl border border-border bg-surface-2 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Link2 size={15} className="text-gold" />
        <h2 className="text-[13.5px] font-bold">Plano de outra unidade da rede</h2>
      </div>

      {data.vinculo ? (
        <>
          <SaldoDoVinculo vinculo={data.vinculo} />
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground">
            Agende normalmente: os serviços acima aparecem como incluídos no plano. A cobrança da assinatura
            continua na unidade de origem. Para mudar um horário de unidade, cancele e agende de novo na outra.
          </p>
          {erro && (
            <p role="alert" className="mt-2 text-xs text-red-soft">
              {erro}
            </p>
          )}
          <button
            type="button"
            onClick={() => setConfirmarDesfazer(true)}
            disabled={desfazer.isPending || !online}
            className="mt-2.5 text-xs font-semibold text-red-soft hover:underline disabled:opacity-60"
          >
            {desfazer.isPending ? 'Desfazendo…' : 'Desfazer vínculo'}
          </button>
          <ConfirmDialog
            open={confirmarDesfazer}
            onOpenChange={setConfirmarDesfazer}
            title="Desfazer o vínculo com o plano da rede?"
            description={`O ${data.vinculo.planoNome} deixa de valer nesta unidade (a assinatura continua na ${data.vinculo.origemNome}). Horários já marcados aqui seguem as regras de cancelamento. Para voltar a usar, gere um novo código na unidade de origem.`}
            confirmLabel="Desfazer vínculo"
            onConfirm={() => {
              setErro(null)
              desfazer.mutate(undefined, { onError: (e) => setErro(mensagemDoCampo(e, ['vinculo'])) })
            }}
          />
        </>
      ) : data.podeVincular ? (
        <form onSubmit={enviar} noValidate>
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Assina um plano em outra unidade da rede? Gere o código lá, em “Assinaturas e cartões”, e informe aqui
            para usar o mesmo saldo nesta unidade.
          </p>
          <label htmlFor="codigo-de-unidade" className="mt-3 mb-1 block text-[11px] text-muted-foreground">
            Código de uso único
          </label>
          <input
            id="codigo-de-unidade"
            value={codigo}
            onChange={(e) => {
              // Aceita com ou sem hífen; o servidor normaliza (XXXX-XXXX).
              setCodigo(e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 16))
              setErro(null)
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-invalid={!!erro}
            aria-describedby={erro ? 'codigo-de-unidade-erro' : undefined}
            className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 font-mono text-sm tracking-widest uppercase outline-none focus:border-gold"
          />
          {erro && (
            <p id="codigo-de-unidade-erro" role="alert" className="mt-1.5 text-xs text-red-soft">
              {erro}
            </p>
          )}
          <button
            type="submit"
            disabled={!codigo.trim() || usar.isPending || !online}
            className="mt-3 w-full rounded-lg bg-gold py-2.5 text-xs font-bold text-primary-foreground disabled:opacity-60"
          >
            {usar.isPending ? 'Validando código…' : 'Vincular plano'}
          </button>
        </form>
      ) : (
        <p role="status" className="text-xs leading-relaxed text-muted-foreground">
          {data.motivo}
        </p>
      )}
    </section>
  )
}
