import { motion, useReducedMotion } from 'framer-motion'
import { Check, Sparkles } from 'lucide-react'
import { AUTOMACAO_ATIVACAO, COMO_FUNCIONA, ENDERECO_EXEMPLO } from '../content'
import { EASE } from '../hooks'
import { Reveal, Stagger, StaggerItem } from '../Reveal'
import { SectionHeading } from './SectionHeading'

/** Como funciona: três passos e a ativação automática que acontece por trás. */
export function HowItWorks() {
  const reduce = useReducedMotion()

  return (
    <section id="como-funciona" tabIndex={-1} aria-labelledby="como-titulo" className="relative scroll-mt-16 px-4 py-24 outline-none sm:px-8 lg:py-32">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/[0.1] to-transparent" />
      <div className="mx-auto max-w-[1240px]">
        <SectionHeading
          id="como-titulo"
          eyebrow="Como funciona"
          titulo="Do cadastro ao primeiro agendamento."
          texto="Sem instalação e sem equipe técnica. Você cuida da configuração da casa; a plataforma cuida do resto."
          centro
        />

        <Stagger className="relative mt-16 grid gap-4 md:grid-cols-3">
          <div aria-hidden className="pointer-events-none absolute top-[38px] right-[16%] left-[16%] hidden h-px bg-gradient-to-r from-gold/0 via-gold/40 to-gold/0 md:block" />
          {COMO_FUNCIONA.map((passo) => (
            <StaggerItem key={passo.numero}>
              <article className="relative h-full rounded-3xl border border-white/[0.08] bg-[#0f1013] p-6 sm:p-7">
                <span className="relative flex size-12 items-center justify-center rounded-2xl border border-gold/40 bg-[#15140f] text-[15px] font-semibold tabular-nums text-[#f0d27a]">
                  {passo.numero}
                </span>
                <h3 className="mt-6 text-[19px] font-semibold tracking-tight text-[#f1eee6]">{passo.titulo}</h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-[#9a9ca3]">{passo.texto}</p>
              </article>
            </StaggerItem>
          ))}
        </Stagger>

        <Reveal className="mt-6">
          <div className="flex flex-col gap-5 rounded-3xl border border-white/[0.08] bg-[linear-gradient(120deg,rgba(201,162,39,0.08),rgba(255,255,255,0.01)_45%)] p-6 sm:p-7 lg:flex-row lg:items-center lg:gap-10">
            <div className="lg:w-[300px] lg:shrink-0">
              <div className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.14em] text-gold uppercase">
                <Sparkles className="size-4" aria-hidden /> Nos bastidores
              </div>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[#a3a5ab]">
                Depois do cadastro, a ativação é automática. Sua página fica em um endereço próprio, como{' '}
                <span className="text-[#e4e2dc]">{ENDERECO_EXEMPLO}</span>.
              </p>
            </div>
            <ol className="grid flex-1 gap-3 sm:grid-cols-3">
              {AUTOMACAO_ATIVACAO.map((item, i) => (
                <li key={item} className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-[#0d0e11]/80 px-4 py-3.5">
                  <motion.span
                    className="flex size-7 shrink-0 items-center justify-center rounded-full bg-status-concluido-bg text-status-concluido-text"
                    initial={reduce ? false : { scale: 0.4, opacity: 0 }}
                    whileInView={{ scale: 1, opacity: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.45, ease: EASE, delay: 0.3 + i * 0.45 }}
                  >
                    <Check className="size-4" aria-hidden />
                  </motion.span>
                  <span className="text-[13.5px] text-[#d4d3cd]">{item}</span>
                </li>
              ))}
            </ol>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
