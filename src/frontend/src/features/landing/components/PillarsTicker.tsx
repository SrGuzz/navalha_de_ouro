import { useReducedMotion } from 'framer-motion'
import { PILARES, type Pilar } from '../content'

function ItemPilar({ pilar, oculto = false }: { pilar: Pilar; oculto?: boolean }) {
  const { Icon, label, detalhe } = pilar
  return (
    <li aria-hidden={oculto || undefined} className="flex shrink-0 items-center gap-3 px-6 sm:px-9">
      <span className="flex size-9 items-center justify-center rounded-xl border border-gold/25 bg-gold/[0.07]">
        <Icon className="size-[18px] text-gold" strokeWidth={1.8} aria-hidden />
      </span>
      <span className="text-[15px] font-semibold text-[#eeece6]">{label}</span>
      <span className="hidden text-[13.5px] text-[#7d8088] sm:inline">{detalhe}</span>
    </li>
  )
}

/**
 * Faixa dos pilares do produto. Em movimento contínuo e discreto (pausa ao
 * passar o mouse ou focar); com animação reduzida vira uma lista estática.
 * A segunda cópia da lista existe só para o loop e fica fora da árvore de
 * acessibilidade.
 */
export function PillarsTicker() {
  const reduce = useReducedMotion()

  return (
    <section aria-label="Pilares da plataforma" className="border-y border-white/[0.06] bg-[#0b0c0e] py-5">
      {reduce ? (
        <ul className="mx-auto flex max-w-[1240px] flex-wrap justify-center gap-y-4">
          {PILARES.map((p) => (
            <ItemPilar key={p.label} pilar={p} />
          ))}
        </ul>
      ) : (
        <div className="lp-marquee overflow-hidden">
          <div className="lp-marquee-track flex w-max">
            {/* Cada metade repete a lista duas vezes para cobrir telas muito largas. */}
            <ul className="flex">
              {PILARES.map((p) => (
                <ItemPilar key={p.label} pilar={p} />
              ))}
              {PILARES.map((p) => (
                <ItemPilar key={`${p.label}-2`} pilar={p} oculto />
              ))}
            </ul>
            <ul className="flex" aria-hidden>
              {[...PILARES, ...PILARES].map((p, i) => (
                <ItemPilar key={`${p.label}-${i}`} pilar={p} />
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  )
}
