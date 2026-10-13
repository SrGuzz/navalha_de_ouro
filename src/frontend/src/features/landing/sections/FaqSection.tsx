import { ChevronDown } from 'lucide-react'
import { PERGUNTAS_FREQUENTES } from '../content'
import { Reveal } from '../Reveal'
import { SectionHeading } from './SectionHeading'

/**
 * Perguntas frequentes. <details> nativo: abre pelo teclado, funciona sem
 * JavaScript e o texto fica no HTML para buscadores e leitores de tela.
 */
export function FaqSection() {
  return (
    <section id="perguntas" tabIndex={-1} aria-labelledby="perguntas-titulo" className="relative scroll-mt-16 px-4 py-24 outline-none sm:px-8 lg:py-28">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/[0.1] to-transparent" />
      <div className="mx-auto max-w-[860px]">
        <SectionHeading id="perguntas-titulo" eyebrow="Dúvidas" titulo="Perguntas frequentes" centro />
        <Reveal className="mt-12 divide-y divide-white/[0.08] rounded-3xl border border-white/[0.08] bg-[#0f1013]">
          {PERGUNTAS_FREQUENTES.map((item) => (
            <details key={item.pergunta} className="group px-5 sm:px-7">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left text-[16px] font-semibold text-[#f3eedf] [&::-webkit-details-marker]:hidden">
                <h3 className="text-[16px] font-semibold">{item.pergunta}</h3>
                <ChevronDown className="size-4 flex-none text-gold transition-transform duration-200 group-open:rotate-180" aria-hidden />
              </summary>
              <p className="pb-5 text-[15px] leading-relaxed text-[#a3a5ab]">{item.resposta}</p>
            </details>
          ))}
        </Reveal>
      </div>
    </section>
  )
}
