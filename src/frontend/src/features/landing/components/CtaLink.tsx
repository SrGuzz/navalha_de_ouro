import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'

type Variante = 'primario' | 'secundario' | 'fantasma'

const VARIANTES: Record<Variante, string> = {
  primario:
    'bg-gold text-[#171409] shadow-[0_8px_30px_-8px_rgba(201,162,39,0.6),inset_0_1px_0_rgba(255,255,255,0.3)] hover:bg-gold-hover',
  secundario: 'border border-white/[0.14] bg-white/[0.03] text-[#eeece6] hover:border-white/30 hover:bg-white/[0.06]',
  fantasma: 'text-[#c5c6c9] hover:text-white',
}

/** Link com cara de botão (navegação real: âncora, cadastro, contato). */
export function CtaLink({
  href,
  children,
  variante = 'primario',
  seta = false,
  className,
}: {
  href: string
  children: ReactNode
  variante?: Variante
  seta?: boolean
  className?: string
}) {
  return (
    <a
      href={href}
      className={cn(
        'group inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-[14.5px] font-semibold transition-[background-color,border-color,color,transform] duration-200 active:translate-y-px',
        VARIANTES[variante],
        className,
      )}
    >
      {children}
      {seta && <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />}
    </a>
  )
}
