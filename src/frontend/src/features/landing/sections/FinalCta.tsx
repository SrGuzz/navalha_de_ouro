import { CONTATO_HREF } from '../content'
import { CtaLink } from '../components/CtaLink'
import { Reveal } from '../Reveal'

/** Chamada final, com um brilho de fundo em movimento lento. */
export function FinalCta({ startUrl }: { startUrl: string }) {
  return (
    <section id="contato" tabIndex={-1} aria-labelledby="cta-titulo" className="scroll-mt-16 px-4 pt-8 pb-24 outline-none sm:px-8 lg:pb-32">
      <div className="relative mx-auto max-w-[1240px] overflow-hidden rounded-[32px] border border-white/[0.09] bg-[#0d0e11] px-6 py-16 text-center sm:px-12 sm:py-24">
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="lp-drift absolute -top-1/2 left-1/2 h-[140%] w-[80%] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(201,162,39,0.22),rgba(201,162,39,0.05)_60%,transparent)]" />
        </div>
        <div aria-hidden className="lp-grid-bg pointer-events-none absolute inset-0 opacity-60" />
        <Reveal className="relative">
          <h2 id="cta-titulo" className="mx-auto max-w-[760px] font-display text-[2.3rem] leading-[1.08] text-[#f5f1e6] sm:text-6xl">
            Sua barbearia, no controle a partir de hoje.
          </h2>
          <p className="mx-auto mt-5 max-w-[560px] text-[16.5px] leading-relaxed text-[#a3a5ab]">
            Agenda, pagamentos, assinaturas e lembretes funcionando juntos. Cadastre a barbearia ou fale com a gente
            para tirar dúvidas.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <CtaLink href={startUrl} seta>
              Cadastrar minha barbearia
            </CtaLink>
            <CtaLink href={CONTATO_HREF} variante="secundario">
              Falar com a equipe Navalha
            </CtaLink>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
