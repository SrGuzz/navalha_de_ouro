import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Globe,
  Lock,
  LockOpen,
  Network,
  PlugZap,
  Rocket,
  ShieldCheck,
  UserCheck,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProvisioningStep, ProvisioningStepState } from '../api'

const ICONES: Record<string, LucideIcon> = {
  cadastro: UserCheck,
  endereco: Globe,
  dns: Network,
  sistema: PlugZap,
  https: ShieldCheck,
  pronto: Rocket,
}

const TAG: Record<ProvisioningStepState, { texto: string; classe: string }> = {
  done: { texto: 'Concluído', classe: 'border-green/40 bg-green/10 text-green' },
  current: { texto: 'Em andamento', classe: 'border-gold/50 bg-gold/10 text-gold' },
  pending: { texto: 'A seguir', classe: 'border-border bg-surface-3 text-muted-2' },
  failed: { texto: 'Com problema', classe: 'border-red-soft/50 bg-red-soft/10 text-red-soft' },
}

type Tom = 'andamento' | 'pronto' | 'falha'

/** Anel de progresso com o percentual contando até o valor atual. */
export function ProgressRing({ valor, tom }: { valor: number; tom: Tom }) {
  const reduzir = useReducedMotion()
  const raio = 54
  const circunferencia = 2 * Math.PI * raio
  const mv = useMotionValue(0)
  const texto = useTransform(mv, (v) => `${Math.round(v)}%`)
  const offset = useTransform(mv, (v) => circunferencia * (1 - v / 100))

  useEffect(() => {
    if (reduzir) {
      mv.set(valor)
      return
    }
    const controle = animate(mv, valor, { duration: 1.1, ease: [0.22, 1, 0.36, 1] })
    return () => controle.stop()
  }, [valor, reduzir, mv])

  const cor = tom === 'pronto' ? 'var(--green)' : tom === 'falha' ? 'var(--red-soft)' : 'var(--gold)'

  return (
    <div className="relative size-36 shrink-0" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={valor} aria-label="Progresso da ativação">
      {tom === 'andamento' && !reduzir && (
        <motion.span
          aria-hidden
          className="absolute inset-0 rounded-full"
          style={{ boxShadow: '0 0 40px -6px rgba(201,162,39,0.45)' }}
          animate={{ opacity: [0.35, 0.9, 0.35] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
      <svg viewBox="0 0 128 128" className="size-full -rotate-90">
        <circle cx="64" cy="64" r={raio} fill="none" stroke="var(--border)" strokeWidth="8" />
        <motion.circle
          cx="64"
          cy="64"
          r={raio}
          fill="none"
          stroke={cor}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circunferencia}
          style={{ strokeDashoffset: offset }}
        />
      </svg>
      {tom === 'andamento' && !reduzir && (
        <motion.span
          aria-hidden
          className="absolute inset-0"
          animate={{ rotate: 360 }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'linear' }}
        >
          <span className="absolute top-[3px] left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-gold shadow-[0_0_12px_rgba(201,162,39,0.9)]" />
        </motion.span>
      )}
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <AnimatePresence mode="wait" initial={false}>
          {tom === 'pronto' ? (
            <motion.span
              key="ok"
              initial={reduzir ? false : { scale: 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 14 }}
              className="flex size-16 items-center justify-center rounded-full bg-green/15 text-green"
            >
              <Check className="size-9" strokeWidth={2.6} />
            </motion.span>
          ) : (
            <motion.span key="pct" className="font-display text-3xl text-ink tabular-nums">
              {texto}
            </motion.span>
          )}
        </AnimatePresence>
        {tom !== 'pronto' && <span className="mt-0.5 text-[11px] tracking-wide text-muted-2 uppercase">concluído</span>}
      </div>
    </div>
  )
}

/** Barra de endereço: o cadeado "fecha" quando o HTTPS fica ativo. */
export function AddressBar({ dominio, seguro }: { dominio: string; seguro: boolean }) {
  const reduzir = useReducedMotion()
  return (
    <div className="relative mt-4 flex max-w-full items-center gap-2 overflow-hidden rounded-full border border-border bg-surface-1 px-3.5 py-2 text-sm">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={seguro ? 'fechado' : 'aberto'}
          initial={reduzir ? false : { scale: 0.4, rotate: -20, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          exit={{ scale: 0.4, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 16 }}
          className={cn('flex', seguro ? 'text-green' : 'text-muted-2')}
          aria-label={seguro ? 'Conexão segura ativa' : 'Conexão segura em preparação'}
          role="img"
        >
          {seguro ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
        </motion.span>
      </AnimatePresence>
      <span className="truncate font-mono text-[13px]">
        <span className="text-muted-2">https://</span>
        <span className="text-ink">{dominio}</span>
      </span>
      {seguro && !reduzir && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/15 to-transparent"
          initial={{ left: '-20%' }}
          animate={{ left: '120%' }}
          transition={{ duration: 1.4, delay: 0.3, ease: 'easeInOut' }}
        />
      )}
    </div>
  )
}

/** Indicador "ao vivo" com a hora da última verificação. */
export function LiveBadge({ texto, ativo }: { texto: string; ativo: boolean }) {
  const reduzir = useReducedMotion()
  return (
    <span className="inline-flex items-center gap-2 text-[12px] text-muted-foreground">
      <span className="relative flex size-2">
        {ativo && !reduzir && <span className="absolute inline-flex size-full animate-ping rounded-full bg-green opacity-60" />}
        <span className={cn('relative inline-flex size-2 rounded-full', ativo ? 'bg-green' : 'bg-muted-2')} />
      </span>
      {texto}
    </span>
  )
}

/** Linha do tempo das etapas, com detalhes expansíveis. */
export function StepTimeline({ steps }: { steps: ProvisioningStep[] }) {
  const foco = steps.find((s) => s.state === 'current' || s.state === 'failed')?.key ?? null
  const [abertas, setAbertas] = useState<Record<string, boolean>>({})
  const reduzir = useReducedMotion()

  // A etapa em foco abre sozinha quando muda; as demais respeitam o clique.
  const aberta = (key: string) => abertas[key] ?? key === foco

  return (
    <ol className="relative" aria-label="Etapas da ativação">
      {steps.map((step, i) => {
        const Icone = ICONES[step.key] ?? Globe
        const ultimo = i === steps.length - 1
        const expandida = aberta(step.key)
        const corpoId = `etapa-${step.key}`
        return (
          <motion.li
            key={step.key}
            className="relative flex gap-4 pb-5 last:pb-0"
            initial={reduzir ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.07, duration: 0.4, ease: 'easeOut' }}
            data-state={step.state}
          >
            {!ultimo && (
              <span aria-hidden className="absolute top-10 bottom-0 left-[19px] w-0.5 overflow-hidden rounded-full bg-border">
                <motion.span
                  className="block size-full origin-top bg-gold"
                  initial={false}
                  animate={{ scaleY: step.state === 'done' ? 1 : 0 }}
                  transition={{ duration: reduzir ? 0 : 0.7, ease: 'easeInOut' }}
                />
              </span>
            )}

            <StepBubble state={step.state} Icone={Icone} />

            <div className="min-w-0 flex-1 pt-1">
              <button
                type="button"
                className="flex w-full items-center gap-2 text-left"
                aria-expanded={expandida}
                aria-controls={corpoId}
                onClick={() => setAbertas((a) => ({ ...a, [step.key]: !expandida }))}
              >
                <span
                  className={cn(
                    'flex-1 text-[15px] font-medium',
                    step.state === 'pending' ? 'text-muted-foreground' : 'text-ink',
                  )}
                >
                  {step.label}
                </span>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={step.state}
                    initial={reduzir ? false : { opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium', TAG[step.state].classe)}
                  >
                    {TAG[step.state].texto}
                  </motion.span>
                </AnimatePresence>
                <ChevronDown
                  aria-hidden
                  className={cn('size-4 shrink-0 text-muted-2 transition-transform duration-200', expandida && 'rotate-180')}
                />
              </button>

              <AnimatePresence initial={false}>
                {expandida && (
                  <motion.div
                    id={corpoId}
                    initial={reduzir ? false : { height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={reduzir ? { opacity: 0 } : { height: 0, opacity: 0 }}
                    transition={{ duration: 0.25, ease: 'easeOut' }}
                    className="overflow-hidden"
                  >
                    <p className="pt-1.5 text-[13px] leading-5 text-muted-foreground">{step.description}</p>
                    {step.detail && <DetailChip texto={step.detail} />}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.li>
        )
      })}
    </ol>
  )
}

function StepBubble({ state, Icone }: { state: ProvisioningStepState; Icone: LucideIcon }) {
  const reduzir = useReducedMotion()
  return (
    <span className="relative z-10 flex size-10 shrink-0 items-center justify-center">
      {state === 'current' && !reduzir && (
        <>
          <motion.span
            aria-hidden
            className="absolute inset-0 rounded-full border-2 border-gold"
            animate={{ scale: [1, 1.45], opacity: [0.7, 0] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
          />
          <motion.span
            aria-hidden
            className="absolute inset-0 rounded-full border-2 border-transparent border-t-gold"
            animate={{ rotate: 360 }}
            transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
          />
        </>
      )}
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={state}
          initial={reduzir ? false : { scale: 0.3, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.3, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 18 }}
          className={cn(
            'flex size-9 items-center justify-center rounded-full border',
            state === 'done' && 'border-green bg-green text-surface-1',
            state === 'current' && 'border-gold/40 bg-gold/15 text-gold',
            state === 'pending' && 'border-border bg-surface-3 text-muted-2',
            state === 'failed' && 'border-red-soft bg-red-soft/15 text-red-soft',
          )}
        >
          {state === 'done' ? (
            <Check className="size-4.5" strokeWidth={3} />
          ) : state === 'failed' ? (
            <AlertTriangle className="size-4.5" />
          ) : (
            <Icone className="size-4.5" />
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/** Subetapa atual com um brilho passando — sinal de que algo está acontecendo. */
function DetailChip({ texto }: { texto: string }) {
  const reduzir = useReducedMotion()
  return (
    <div className="relative mt-2.5 inline-flex max-w-full items-center gap-2 overflow-hidden rounded-lg border border-gold/30 bg-gold/5 px-3 py-1.5 text-[12.5px] text-gold">
      <span className="flex gap-0.5" aria-hidden>
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="size-1 rounded-full bg-gold"
            animate={reduzir ? undefined : { opacity: [0.2, 1, 0.2], y: [0, -2, 0] }}
            transition={{ duration: 1, repeat: Infinity, delay: i * 0.18 }}
          />
        ))}
      </span>
      <span className="truncate">{texto}</span>
      {!reduzir && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-12 bg-gradient-to-r from-transparent via-gold/20 to-transparent"
          animate={{ left: ['-30%', '130%'] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut', repeatDelay: 0.6 }}
        />
      )}
    </div>
  )
}

/** Explosão de confete quando a barbearia fica no ar (some sozinha). */
export function Celebration() {
  const reduzir = useReducedMotion()
  const particulas = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => {
        const angulo = (i / 28) * Math.PI * 2 + (i % 3) * 0.2
        const distancia = 90 + ((i * 37) % 70)
        return {
          x: Math.cos(angulo) * distancia,
          y: Math.sin(angulo) * distancia - 30,
          cor: ['#c9a227', '#f0d27a', '#3fa96f', '#e2a93b'][i % 4],
          giro: (i % 2 ? 1 : -1) * (180 + i * 12),
          largo: i % 3 === 0,
        }
      }),
    [],
  )
  if (reduzir) return null
  return (
    <div aria-hidden className="pointer-events-none absolute top-20 left-1/2 z-20">
      {particulas.map((p, i) => (
        <motion.span
          key={i}
          className={cn('absolute rounded-sm', p.largo ? 'h-1.5 w-3' : 'size-2')}
          style={{ backgroundColor: p.cor }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 0.6 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 120], opacity: [1, 1, 0], rotate: p.giro, scale: 1 }}
          transition={{ duration: 1.8, ease: 'easeOut', times: [0, 0.45, 1] }}
        />
      ))}
    </div>
  )
}
