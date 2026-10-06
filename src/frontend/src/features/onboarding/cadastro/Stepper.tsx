import { motion } from 'framer-motion'
import { Check, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface StepperProps {
  passos: Array<{ titulo: string; icone: LucideIcon }>
  atual: number
  /** Maior passo já liberado: os anteriores a ele podem ser revisitados. */
  liberado: number
  onIr: (passo: number) => void
  bloqueado?: boolean
}

/** Indicador de passos com barra de progresso animada; passos concluídos são clicáveis. */
export function Stepper({ passos, atual, liberado, onIr, bloqueado }: StepperProps) {
  const progresso = passos.length > 1 ? atual / (passos.length - 1) : 0

  return (
    <nav aria-label="Etapas do cadastro" className="mb-7">
      <ol className="relative flex items-start justify-between">
        <span aria-hidden className="absolute top-[17px] right-7 left-7 h-0.5 sm:right-10 sm:left-10 rounded-full bg-border">
          <motion.span
            className="block h-full origin-left rounded-full bg-gold"
            initial={false}
            animate={{ scaleX: progresso }}
            transition={{ duration: 0.45, ease: 'easeInOut' }}
          />
        </span>
        {passos.map((passo, i) => {
          const feito = i < atual
          const ativo = i === atual
          const clicavel = i !== atual && i <= liberado && !bloqueado
          const Icone = passo.icone
          return (
            <li key={passo.titulo} className="relative z-10 flex w-14 flex-col items-center gap-1.5 sm:w-20">
              <button
                type="button"
                onClick={() => clicavel && onIr(i)}
                disabled={!clicavel}
                aria-current={ativo ? 'step' : undefined}
                aria-label={`Etapa ${i + 1}: ${passo.titulo}${feito ? ' (concluído)' : ativo ? ' (atual)' : ''}`}
                className={cn(
                  'flex size-9 items-center justify-center rounded-full border-2 transition-colors duration-300',
                  feito && 'border-gold bg-gold text-surface-1',
                  ativo && 'border-gold bg-surface-2 text-gold shadow-[0_0_0_4px_rgba(201,162,39,0.15)]',
                  !feito && !ativo && 'border-border bg-surface-2 text-muted-2',
                  clicavel && 'cursor-pointer hover:scale-105',
                  'disabled:cursor-default',
                )}
              >
                <motion.span
                  key={feito ? 'feito' : 'icone'}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                  className="flex"
                >
                  {feito ? <Check className="size-4" strokeWidth={3} /> : <Icone className="size-4" />}
                </motion.span>
              </button>
              <span
                className={cn(
                  'text-center text-[10.5px] leading-3 transition-colors sm:text-[11.5px]',
                  ativo ? 'font-semibold text-ink' : feito ? 'text-foreground/80' : 'text-muted-2',
                  !ativo && 'max-sm:sr-only',
                )}
              >
                {passo.titulo}
              </span>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
