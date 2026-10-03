import { useEffect, useRef } from 'react'
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion'
import { EASE, useFinePointer, useRichMotion } from '../hooks'
import { PRODUTO } from '../content'
import { CtaLink } from './CtaLink'
import { HeroDashboard } from './HeroDashboard'

/**
 * Hero: título editorial, chamada, CTAs e o painel do produto como peça
 * principal. Em telas grandes o painel começa inclinado e se endireita conforme
 * o scroll; a luz de fundo acompanha o cursor só com mouse (nunca no touch) e
 * só com animação liberada.
 */
export function Hero({ startUrl }: { startUrl: string }) {
  const secao = useRef<HTMLElement>(null)
  const luz = useRef<HTMLDivElement>(null)
  const mockup = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  const ponteiroFino = useFinePointer()
  const rico = useRichMotion()

  // Luz que segue o cursor: um listener só na seção, agrupado por frame.
  useEffect(() => {
    const el = secao.current
    const alvo = luz.current
    if (!el || !alvo || !ponteiroFino || reduce) return
    let frame = 0
    let x = 0
    let y = 0
    const aplicar = () => {
      frame = 0
      const r = el.getBoundingClientRect()
      alvo.style.setProperty('--gx', `${x - r.left}px`)
      alvo.style.setProperty('--gy', `${y - r.top}px`)
    }
    const mover = (e: PointerEvent) => {
      x = e.clientX
      y = e.clientY
      if (!frame) frame = requestAnimationFrame(aplicar)
    }
    el.addEventListener('pointermove', mover, { passive: true })
    return () => {
      el.removeEventListener('pointermove', mover)
      cancelAnimationFrame(frame)
    }
  }, [ponteiroFino, reduce])

  const { scrollYProgress } = useScroll({ target: mockup, offset: ['start end', 'start 0.18'] })
  const rotateX = useTransform(scrollYProgress, [0, 1], [18, 0])
  const scale = useTransform(scrollYProgress, [0, 1], [0.93, 1])
  const y = useTransform(scrollYProgress, [0, 1], [30, 0])

  const entrada = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 24 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.8, ease: EASE, delay },
        }

  return (
    <section
      ref={secao}
      id="topo"
      tabIndex={-1}
      aria-labelledby="hero-titulo"
      className="relative isolate overflow-hidden px-4 pt-28 pb-16 outline-none sm:px-8 sm:pt-36 lg:pb-24"
    >
      {/* Fundo: grade apagada, brilho dourado no topo e luz do cursor. */}
      <div aria-hidden className="lp-grid-bg pointer-events-none absolute inset-0 -z-10" />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 -z-10 h-[620px] w-[1100px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(201,162,39,0.18),rgba(201,162,39,0.04)_55%,transparent)]"
      />
      <div ref={luz} aria-hidden className="lp-cursor-light pointer-events-none absolute top-0 left-0 -z-10 hidden size-[760px] rounded-full lg:block" />

      <div className="mx-auto max-w-[1240px]">
        <motion.div {...entrada(0)}>
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/[0.07] py-1 pr-3.5 pl-1.5 text-[12px] font-medium text-[#e9d38f]">
            <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[10.5px] font-semibold tracking-[0.08em] text-[#f3dc8e] uppercase">
              {PRODUTO}
            </span>
            Gestão para barbearias
          </span>
        </motion.div>

        <h1
          id="hero-titulo"
          className="mt-6 max-w-[1000px] font-display text-[2.6rem] leading-[1.04] tracking-[-0.01em] text-[#f5f1e6] sm:text-6xl lg:text-[4.3rem] xl:text-[5.4rem]"
        >
          <motion.span className="inline lg:block" {...entrada(0.08)}>
            A tecnologia que coloca
          </motion.span>{' '}
          <motion.span className="inline lg:block" {...entrada(0.18)}>
            sua barbearia <span className="lp-gold-text">no controle.</span>
          </motion.span>
        </h1>

        <div className="mt-7 grid gap-7 lg:mt-9 xl:grid-cols-[minmax(0,560px)_1fr] xl:items-end">
          <motion.p {...entrada(0.3)} className="max-w-[620px] text-[16.5px] leading-relaxed text-[#a3a5ab] sm:text-[18px]">
            Agenda online, clientes, assinaturas, pagamentos e lembretes por WhatsApp em uma única plataforma. Seu
            cliente agenda e paga pelo celular; você acompanha a operação inteira em um painel claro.
          </motion.p>
          <motion.div {...entrada(0.4)} className="flex flex-col gap-3 xl:items-end">
            <div className="flex flex-wrap gap-3">
              <CtaLink href={startUrl} seta>
                Começar agora
              </CtaLink>
              <CtaLink href="#produto" variante="secundario">
                Ver o sistema em ação
              </CtaLink>
            </div>
            <p className="text-[12.5px] text-[#7d8088]">Funciona no navegador do computador e do celular, sem instalar nada.</p>
          </motion.div>
        </div>

        <div ref={mockup} className="relative mt-14 [perspective:1800px] sm:mt-16">
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, ease: EASE, delay: 0.35 }}
          >
            <motion.div style={rico ? { rotateX, scale, y, transformOrigin: '50% 0%' } : undefined}>
              <HeroDashboard />
            </motion.div>
          </motion.div>
          <div aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-px h-28 bg-gradient-to-t from-[#08090b] to-transparent" />
        </div>
        <p className="mt-4 text-center text-[11.5px] text-[#6f727a]">Tela ilustrativa, com dados de exemplo.</p>
      </div>
    </section>
  )
}
