import { cn } from '@/lib/utils'

/** Cabeçalho padrão das seções: sobretítulo, título (h2) e apoio. */
export function SectionHeading({
  id,
  eyebrow,
  titulo,
  texto,
  centro = false,
  className,
}: {
  id: string
  eyebrow: string
  titulo: string
  texto?: string
  centro?: boolean
  className?: string
}) {
  return (
    <div className={cn('max-w-[720px]', centro && 'mx-auto text-center', className)}>
      <div className={cn('flex items-center gap-2.5', centro && 'justify-center')}>
        <span aria-hidden className="h-px w-6 bg-gradient-to-r from-transparent to-gold" />
        <span className="text-[12px] font-semibold tracking-[0.18em] text-gold uppercase">{eyebrow}</span>
      </div>
      <h2 id={id} className="mt-4 font-display text-[2.1rem] leading-[1.1] text-[#f3eedf] sm:text-5xl">
        {titulo}
      </h2>
      {texto && <p className="mt-5 text-[16.5px] leading-relaxed text-[#a3a5ab]">{texto}</p>}
    </div>
  )
}
