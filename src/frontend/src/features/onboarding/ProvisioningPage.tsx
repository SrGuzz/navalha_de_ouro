import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { AlertTriangle, ArrowRight, CircleAlert, Copy, ExternalLink, Hourglass, Mail } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/features/landing/components/BrandMark'
import { fetchProvisioningStatus, type ProvisioningStatus } from './api'
import { AddressBar, Celebration, LiveBadge, ProgressRing, StepTimeline } from './provisioning/components'
import { duracao, etapaEmFoco, progresso, tempoDecorrido } from './provisioning/progress'

/** Em andamento: consulta a cada 4 s. Com falha: a cada 30 s (a equipe pode retomar). */
function intervalo(data: ProvisioningStatus | undefined): number | false {
  if (data?.ready) return false
  return data?.failed ? 30_000 : 4_000
}

/** Relógio de 1 s para os textos "há X s" ficarem vivos. */
function useAgora(ativo: boolean) {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    if (!ativo) return
    const id = window.setInterval(() => setAgora(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [ativo])
  return agora
}

export function ProvisioningPage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const { data, isError, dataUpdatedAt } = useQuery({
    queryKey: ['onboarding', 'provisioning', token],
    queryFn: () => fetchProvisioningStatus(token),
    enabled: token.length === 64,
    refetchInterval: (query) => intervalo(query.state.data),
    refetchIntervalInBackground: true,
    retry: 3,
  })

  const invalid = token.length !== 64 || (isError && !data)
  const agora = useAgora(!!data && !data.ready)

  // Comemora só na transição para "pronto" vista nesta página.
  const jaEstavaPronto = useRef<boolean | null>(null)
  const [comemorar, setComemorar] = useState(false)
  useEffect(() => {
    if (!data) return
    if (jaEstavaPronto.current === false && data.ready) setComemorar(true)
    jaEstavaPronto.current = data.ready
  }, [data])

  const pct = progresso(data)
  const foco = data ? etapaEmFoco(data.steps) : undefined
  const indiceFoco = data && foco ? data.steps.findIndex((s) => s.key === foco.key) + 1 : 0
  const httpsOk = !!data?.steps.find((s) => s.key === 'https' && s.state === 'done')
  const tempoTotal = data ? duracao(data.startedAt, data.completedAt) : null

  useEffect(() => {
    const anterior = document.title
    document.title = data?.ready
      ? 'Barbearia no ar!'
      : data?.failed
        ? 'Ativação pausada'
        : data
          ? `(${pct}%) Preparando sua barbearia`
          : 'Acompanhar ativação'
    return () => {
      document.title = anterior
    }
  }, [data, pct])

  async function copiarLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast.success('Link de acompanhamento copiado')
    } catch {
      toast.error('Não foi possível copiar. Copie o endereço da barra do navegador.')
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen overflow-hidden bg-surface-1 px-4 py-8 sm:py-12">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(60%_100%_at_50%_0%,rgba(201,162,39,0.16),transparent)]"
        />
        <div className="relative mx-auto w-full max-w-xl">
          <div className="mb-6 flex justify-center">
            <BrandMark />
          </div>

          <motion.main
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            className="relative rounded-2xl border border-border bg-surface-2 shadow-xl"
          >
            {comemorar && <Celebration />}

            {invalid ? (
              <Invalido />
            ) : !data ? (
              <Carregando />
            ) : (
              <>
                <section className="flex flex-col items-center px-5 pt-7 pb-6 text-center sm:px-8">
                  <ProgressRing valor={pct} tom={data.ready ? 'pronto' : data.failed ? 'falha' : 'andamento'} />

                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={data.ready ? 'pronto' : data.failed ? 'falha' : 'andamento'}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.3 }}
                      className="mt-5"
                    >
                      <h1 className="font-display text-2xl text-ink sm:text-[28px]">
                        {data.ready
                          ? `${data.tenant.nome} está no ar!`
                          : data.failed
                            ? 'Precisamos de um instante'
                            : `Preparando ${data.tenant.nome}`}
                      </h1>
                      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                        {data.ready
                          ? `Tudo configurado${tempoTotal ? ` em ${tempoTotal}` : ''}, com conexão segura. Já dá para entrar no painel.`
                          : data.failed
                            ? 'Uma etapa não foi concluída. Nossa equipe já foi avisada e vai retomar daqui — você não precisa refazer o cadastro.'
                            : 'Estamos montando tudo para você. Costuma levar de 2 a 10 minutos — pode fechar esta página e voltar quando quiser.'}
                      </p>
                    </motion.div>
                  </AnimatePresence>

                  <AddressBar dominio={data.domain} seguro={data.ready || httpsOk} />

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
                    {!data.ready && foco && (
                      <span className="text-[12px] text-muted-foreground">
                        Etapa {indiceFoco} de {data.steps.length}
                      </span>
                    )}
                    <LiveBadge
                      ativo={!data.ready}
                      texto={
                        data.ready
                          ? 'Ativação concluída'
                          : data.failed
                            ? `Verificando a cada 30 s · ${tempoDecorrido(dataUpdatedAt, agora)}`
                            : `Ao vivo · atualizado ${tempoDecorrido(dataUpdatedAt, agora)}`
                      }
                    />
                  </div>

                  <div aria-live="polite" className="sr-only">
                    {data.ready ? 'Sua barbearia está pronta.' : foco ? `${foco.label}${foco.detail ? `: ${foco.detail}` : ''}` : ''}
                  </div>
                </section>

                <AnimatePresence initial={false}>
                  {(data.retrying || data.failed) && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden px-5 sm:px-8"
                    >
                      <div
                        role="status"
                        className={
                          data.failed
                            ? 'mb-5 flex gap-3 rounded-xl border border-red-soft/40 bg-red-soft/10 p-3.5 text-left text-[13px] leading-5 text-red-soft'
                            : 'mb-5 flex gap-3 rounded-xl border border-amber/40 bg-amber/10 p-3.5 text-left text-[13px] leading-5 text-amber'
                        }
                      >
                        {data.failed ? (
                          <AlertTriangle className="mt-0.5 size-4.5 shrink-0" />
                        ) : (
                          <Hourglass className="mt-0.5 size-4.5 shrink-0" />
                        )}
                        <span>
                          {data.failed
                            ? `Paramos em "${foco?.label ?? 'uma etapa'}". Esta página continua de olho e atualiza sozinha quando retomarmos.`
                            : 'Esta etapa está levando um pouco mais que o normal. Já estamos tentando de novo automaticamente.'}
                        </span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <section className="border-t border-border px-5 py-6 sm:px-8" aria-labelledby="titulo-etapas">
                  <h2 id="titulo-etapas" className="mb-4 text-[12px] font-semibold tracking-[0.14em] text-muted-2 uppercase">
                    {data.ready ? 'O que fizemos' : 'O que estamos fazendo'}
                  </h2>
                  <StepTimeline steps={data.steps} />
                </section>

                <AnimatePresence initial={false}>
                  {data.ready && data.loginUrl && (
                    <motion.section
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.25 }}
                      className="flex flex-col gap-2.5 border-t border-border px-5 py-5 sm:flex-row sm:px-8"
                    >
                      <Button className="flex-1" asChild>
                        <a href={data.loginUrl}>
                          Entrar no painel
                          <ArrowRight className="size-4" />
                        </a>
                      </Button>
                      {data.siteUrl && (
                        <Button variant="outline" className="flex-1" asChild>
                          <a href={data.siteUrl} target="_blank" rel="noreferrer">
                            Ver minha página
                            <ExternalLink className="size-4" />
                          </a>
                        </Button>
                      )}
                    </motion.section>
                  )}
                </AnimatePresence>

                <footer className="flex flex-col gap-3 rounded-b-2xl border-t border-border bg-surface-1/60 px-5 py-4 sm:flex-row sm:items-center sm:px-8">
                  <span className="flex flex-1 items-start gap-2.5 text-[12.5px] leading-5 text-muted-foreground">
                    <Mail className="mt-0.5 size-4 shrink-0 text-gold" />
                    {data.ready
                      ? 'Enviamos o acesso para o seu e-mail. Use a senha definida no cadastro.'
                      : 'Enviamos este link para o seu e-mail. Avisaremos por lá quando estiver pronto.'}
                  </span>
                  {!data.ready && (
                    <Button variant="outline" size="sm" onClick={copiarLink}>
                      <Copy className="size-3.5" />
                      Copiar link
                    </Button>
                  )}
                </footer>
              </>
            )}
          </motion.main>
        </div>
      </div>
    </MotionConfig>
  )
}

function Carregando() {
  return (
    <div className="flex flex-col items-center gap-4 px-6 py-14" aria-busy="true">
      <div className="size-36 animate-pulse rounded-full border-8 border-border" />
      <div className="h-6 w-56 animate-pulse rounded bg-surface-3" />
      <div className="h-4 w-72 max-w-full animate-pulse rounded bg-surface-3" />
      <span className="sr-only">Carregando o andamento…</span>
    </div>
  )
}

function Invalido() {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-5 flex size-14 items-center justify-center rounded-full bg-red-soft/10 text-red-soft">
        <CircleAlert className="size-7" />
      </div>
      <h1 className="font-display text-2xl text-ink">Link de acompanhamento inválido</h1>
      <p className="mt-3 max-w-sm text-sm leading-6 text-muted-foreground">
        O endereço está incompleto ou não existe mais. Use o link do e-mail que enviamos após o cadastro.
      </p>
    </div>
  )
}
