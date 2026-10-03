import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { JORNADA } from '../content'
import { EASE } from '../hooks'
import { Reveal } from '../Reveal'
import { MockPhone } from '../components/mock'
import { JourneyScreen } from './JourneyScreens'
import { SectionHeading } from './SectionHeading'

const INTERVALO_MS = 4200

/**
 * Jornada do cliente final em seis etapas. Avança sozinha enquanto a seção está
 * visível (pausa com mouse/foco em cima e para de vez quando a pessoa escolhe
 * uma etapa); com animação reduzida não avança sozinha. As etapas são abas
 * navegáveis por teclado (setas, Home, End).
 */
export function CustomerJourney() {
  const secao = useRef<HTMLElement>(null)
  const abas = useRef<(HTMLButtonElement | null)[]>([])
  const reduce = useReducedMotion()
  const visivel = useInView(secao, { margin: '-25% 0px -25% 0px' })
  const [ativo, setAtivo] = useState(0)
  const [escolheu, setEscolheu] = useState(false)
  const [pausado, setPausado] = useState(false)
  const automatico = visivel && !reduce && !escolheu && !pausado

  useEffect(() => {
    if (!automatico) return
    const id = window.setInterval(() => setAtivo((i) => (i + 1) % JORNADA.length), INTERVALO_MS)
    return () => window.clearInterval(id)
  }, [automatico])

  function escolher(i: number, focar = false) {
    setEscolheu(true)
    setAtivo(i)
    if (focar) abas.current[i]?.focus()
  }

  function teclado(e: KeyboardEvent<HTMLDivElement>) {
    const ultimo = JORNADA.length - 1
    const mapa: Record<string, number> = {
      ArrowDown: ativo === ultimo ? 0 : ativo + 1,
      ArrowRight: ativo === ultimo ? 0 : ativo + 1,
      ArrowUp: ativo === 0 ? ultimo : ativo - 1,
      ArrowLeft: ativo === 0 ? ultimo : ativo - 1,
      Home: 0,
      End: ultimo,
    }
    if (e.key in mapa) {
      e.preventDefault()
      escolher(mapa[e.key], true)
    }
  }

  const etapa = JORNADA[ativo]

  return (
    <section
      ref={secao}
      aria-labelledby="jornada-titulo"
      className="relative overflow-hidden px-4 py-24 sm:px-8 lg:py-32"
    >
      <div aria-hidden className="pointer-events-none absolute top-1/3 -left-40 size-[520px] rounded-full bg-gold/[0.06] blur-[120px]" />
      <div className="relative mx-auto max-w-[1240px]">
        <Reveal>
          <SectionHeading
            id="jornada-titulo"
            eyebrow="Para o cliente da barbearia"
            titulo="Do primeiro clique ao lembrete, tudo pelo celular."
            texto="Seu cliente agenda sozinho, sem baixar aplicativo e sem esperar resposta no WhatsApp."
          />
        </Reveal>

        <div
          className="mt-14 grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-20"
          onPointerEnter={() => setPausado(true)}
          onPointerLeave={() => setPausado(false)}
          onFocus={() => setPausado(true)}
          onBlur={() => setPausado(false)}
        >
          <div role="tablist" aria-label="Etapas da jornada do cliente" aria-orientation="vertical" onKeyDown={teclado} className="order-2 space-y-1.5 lg:order-1">
            {JORNADA.map((passo, i) => {
              const sel = i === ativo
              return (
                <button
                  key={passo.id}
                  ref={(el) => {
                    abas.current[i] = el
                  }}
                  id={`jornada-aba-${passo.id}`}
                  type="button"
                  role="tab"
                  aria-selected={sel}
                  aria-controls="jornada-painel"
                  tabIndex={sel ? 0 : -1}
                  onClick={() => escolher(i)}
                  className={cn(
                    'relative w-full overflow-hidden rounded-2xl border px-5 py-4 text-left transition-colors duration-300',
                    sel ? 'border-white/[0.12] bg-white/[0.04]' : 'border-transparent hover:bg-white/[0.02]',
                  )}
                >
                  <div className="flex items-baseline gap-4">
                    <span className={cn('text-[12px] font-semibold tabular-nums', sel ? 'text-gold' : 'text-[#6f727a]')}>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div>
                      <div className={cn('text-[16.5px] font-semibold', sel ? 'text-[#f3eedf]' : 'text-[#a3a5ab]')}>{passo.titulo}</div>
                      <p className={cn('mt-1 text-[14px] leading-relaxed text-[#9a9ca3]', !sel && 'hidden lg:block lg:text-[#6f727a]')}>
                        {passo.texto}
                      </p>
                    </div>
                  </div>
                  {sel && automatico && (
                    <motion.span
                      key={`progresso-${ativo}`}
                      aria-hidden
                      className="absolute bottom-0 left-0 h-0.5 w-full origin-left bg-gold/70"
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: INTERVALO_MS / 1000, ease: 'linear' }}
                    />
                  )}
                </button>
              )
            })}
          </div>

          <div
            id="jornada-painel"
            role="tabpanel"
            aria-labelledby={`jornada-aba-${etapa.id}`}
            className="order-1 lg:order-2"
          >
            <MockPhone>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={etapa.id}
                  className="absolute inset-0"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, x: -40 }}
                  transition={{ duration: 0.45, ease: EASE }}
                >
                  <JourneyScreen id={etapa.id} />
                </motion.div>
              </AnimatePresence>
            </MockPhone>
          </div>
        </div>
      </div>
    </section>
  )
}
