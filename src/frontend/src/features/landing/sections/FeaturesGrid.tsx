import type { PointerEvent } from 'react'
import { cn } from '@/lib/utils'
import { RECURSOS, type Recurso } from '../content'
import { useFinePointer } from '../hooks'
import { Stagger, StaggerItem } from '../Reveal'
import { FeatureVisual } from './FeatureVisuals'
import { SectionHeading } from './SectionHeading'

/** Grade editorial (bento) dos recursos, com entrada em cascata. */
export function FeaturesGrid() {
  return (
    <section id="recursos" tabIndex={-1} aria-labelledby="recursos-titulo" className="relative scroll-mt-16 px-4 py-24 outline-none sm:px-8 lg:py-32">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/[0.1] to-transparent" />
      <div className="mx-auto max-w-[1240px]">
        <SectionHeading
          id="recursos-titulo"
          eyebrow="Recursos"
          titulo="Tudo o que a barbearia usa no dia a dia."
          texto="Cada parte conversa com a outra: o agendamento vira atendimento, o atendimento vira pagamento e tudo aparece no relatório."
        />
        <Stagger className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-6">
          {RECURSOS.map((recurso) => (
            <StaggerItem key={recurso.id} className={recurso.span}>
              <CardRecurso recurso={recurso} />
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  )
}

function CardRecurso({ recurso }: { recurso: Recurso }) {
  const ponteiroFino = useFinePointer()
  const largo = recurso.id === 'admin'

  // Destaque que acompanha o ponteiro: listener só no próprio card.
  function mover(e: PointerEvent<HTMLElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--sx', `${e.clientX - r.left}px`)
    e.currentTarget.style.setProperty('--sy', `${e.clientY - r.top}px`)
  }

  return (
    <article
      onPointerMove={ponteiroFino ? mover : undefined}
      className={cn(
        'lp-spotlight group relative flex h-full flex-col overflow-hidden rounded-3xl border border-white/[0.08] bg-[linear-gradient(180deg,#121317,#0d0e11)] p-5 transition-[border-color,transform] duration-300 sm:p-6',
        'hover:-translate-y-0.5 hover:border-white/[0.16]',
        largo && 'lg:grid lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center lg:gap-10',
      )}
    >
      <div className={cn('@container relative h-[196px]', largo && 'lg:order-2')}>
        <FeatureVisual id={recurso.id} />
      </div>
      <div className={cn('relative mt-6', largo && 'lg:order-1 lg:mt-0')}>
        <h3 className="text-[18px] font-semibold tracking-tight text-[#f1eee6]">{recurso.titulo}</h3>
        <p className="mt-2 text-[14.5px] leading-relaxed text-[#9a9ca3]">{recurso.texto}</p>
      </div>
    </article>
  )
}
