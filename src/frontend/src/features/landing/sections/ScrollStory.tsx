import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { HISTORIA } from '../content'
import { EASE } from '../hooks'
import { Reveal } from '../Reveal'
import { SectionHeading } from './SectionHeading'
import { StoryScreen } from './StoryScreens'

/**
 * "Do improviso ao controle": no desktop, o texto rola e a tela ao lado fica
 * fixa (sticky), trocando conforme a etapa que cruza o meio da viewport. No
 * celular vira uma sequência vertical simples — cada etapa com a sua tela, sem
 * scroll travado.
 */
export function ScrollStory() {
  const reduce = useReducedMotion()
  const [ativo, setAtivo] = useState(0)
  const etapas = useRef<(HTMLLIElement | null)[]>([])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setAtivo(Number((entry.target as HTMLElement).dataset.indice))
        }
      },
      { rootMargin: '-48% 0px -48% 0px' },
    )
    etapas.current.forEach((el) => el && observer.observe(el))
    return () => observer.disconnect()
  }, [])

  const etapaAtiva = HISTORIA[ativo]

  return (
    <section id="produto" tabIndex={-1} aria-labelledby="historia-titulo" className="relative scroll-mt-16 px-4 py-24 outline-none sm:px-8 lg:py-32">
      <div className="mx-auto max-w-[1240px]">
        <Reveal>
          <SectionHeading
            id="historia-titulo"
            eyebrow="Do improviso ao controle"
            titulo="A operação inteira, organizada em um só lugar."
            texto="Veja como uma barbearia sai das mensagens soltas para um atendimento que se organiza sozinho."
          />
        </Reveal>

        <div className="mt-14 lg:mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-20">
          <div className="relative">
            {/* Linha de progresso (desktop). */}
            <div aria-hidden className="absolute top-[12vh] bottom-[12vh] left-0 hidden w-px bg-white/[0.08] lg:block">
              <motion.div
                className="h-full w-full origin-top bg-gradient-to-b from-gold to-[#f0d27a]"
                animate={{ scaleY: (ativo + 1) / HISTORIA.length }}
                transition={{ duration: reduce ? 0 : 0.6, ease: EASE }}
              />
            </div>

            <ol>
            {HISTORIA.map((etapa, i) => (
              <li
                key={etapa.id}
                ref={(el) => {
                  etapas.current[i] = el
                }}
                data-indice={i}
                aria-current={i === ativo ? 'step' : undefined}
                className="border-t border-white/[0.06] py-10 first:border-t-0 first:pt-0 lg:flex lg:min-h-[74vh] lg:items-center lg:border-t-0 lg:py-0 lg:pl-12"
              >
                <div className={cn('transition-opacity duration-500', i === ativo ? 'lg:opacity-100' : 'lg:opacity-45')}>
                  <div className="flex items-center gap-3 text-[12px] font-semibold tracking-[0.14em] uppercase">
                    <span className="text-[#7d8088] tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                    <span className={etapa.id === 'antes' ? 'text-[#e79490]' : 'text-gold'}>{etapa.tag}</span>
                  </div>
                  <h3 className="mt-4 max-w-[460px] font-display text-[1.9rem] leading-[1.12] text-[#f3eedf] sm:text-[2.4rem]">
                    {etapa.titulo}
                  </h3>
                  <p className="mt-4 max-w-[460px] text-[16px] leading-relaxed text-[#a3a5ab]">{etapa.texto}</p>
                  <div className="mt-8 lg:hidden">
                    <StoryScreen id={etapa.id} />
                  </div>
                </div>
              </li>
            ))}
            </ol>
          </div>

          <div className="hidden lg:block">
            <div className="sticky top-[calc(50vh-235px)]">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={etapaAtiva.id}
                  initial={reduce ? false : { opacity: 0, y: 24, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? undefined : { opacity: 0, y: -16, scale: 0.98 }}
                  transition={{ duration: 0.45, ease: EASE }}
                >
                  <StoryScreen id={etapaAtiva.id} />
                </motion.div>
              </AnimatePresence>
              <div className="mt-5 flex items-center justify-center gap-2" aria-hidden>
                {HISTORIA.map((etapa, i) => (
                  <span
                    key={etapa.id}
                    className={cn(
                      'h-1 w-8 rounded-full transition-[transform,background-color] duration-500',
                      i === ativo ? 'bg-gold' : 'scale-x-[0.375] bg-white/15',
                    )}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
