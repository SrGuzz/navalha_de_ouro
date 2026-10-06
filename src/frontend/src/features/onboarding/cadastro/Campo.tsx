import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, CircleCheck, Loader2 } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useTremor } from './hooks'

export interface PropsDoInput {
  id: string
  'aria-invalid': boolean | undefined
  'aria-describedby': string | undefined
  className: string
}

interface CampoProps {
  id: string
  label: string
  /** Mensagem de erro já decidida pelo formulário (null = sem erro visível). */
  erro?: string | null
  /** Mostra o ✓ verde dentro do campo. */
  valido?: boolean
  carregando?: boolean
  /** Dica exibida quando não há erro. */
  dica?: ReactNode
  /** Muda a cada tentativa frustrada de avançar: o campo com erro "balança". */
  tremor?: number
  /** Campos com botão próprio à direita (ex.: senha) não recebem o ícone de status. */
  semIcone?: boolean
  /** Conteúdo extra abaixo da mensagem (sugestões, medidor etc.). */
  extra?: ReactNode
  children: (props: PropsDoInput) => ReactNode
}

/** Rótulo + campo + status + mensagem de erro logo abaixo do próprio input. */
export function Campo({ id, label, erro, valido, carregando, dica, tremor = 0, semIcone, extra, children }: CampoProps) {
  const erroId = `${id}-erro`
  const dicaId = `${id}-dica`
  const temErro = !!erro
  const status = carregando ? 'carregando' : temErro ? 'erro' : valido ? 'ok' : null
  const tremer = useTremor(tremor, temErro)

  return (
    <div>
      <Label htmlFor={id} className="mb-1.5 text-[12.5px] text-foreground/90">
        {label}
      </Label>
      <motion.div animate={tremer} className="relative">
        {children({
          id,
          'aria-invalid': temErro || undefined,
          'aria-describedby': temErro ? erroId : dica ? dicaId : undefined,
          className: cn(
            'h-10 rounded-lg bg-surface-1/60 transition-[border-color,box-shadow] duration-200',
            !semIcone && 'pr-9',
            valido && !temErro && 'border-green/60 focus-visible:border-green focus-visible:ring-green/25',
          ),
        })}
        {!semIcone && (
          <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3" aria-hidden>
            <AnimatePresence mode="wait" initial={false}>
              {status && (
                <motion.span
                  key={status}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.4, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                  className="flex"
                >
                  {status === 'carregando' && <Loader2 className="size-4 animate-spin text-muted-2" />}
                  {status === 'erro' && <AlertCircle className="size-4 text-red-soft" />}
                  {status === 'ok' && <CircleCheck className="size-4 text-green" />}
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        )}
      </motion.div>

      <AnimatePresence initial={false}>
        {temErro ? (
          <motion.p
            key={`erro-${erro}`}
            id={erroId}
            role="alert"
            initial={{ opacity: 0, height: 0, y: -4 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden pt-1.5 text-[12px] leading-4 text-red-soft"
          >
            {erro}
          </motion.p>
        ) : dica ? (
          <motion.p
            key="dica"
            id={dicaId}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pt-1.5 text-[11.5px] leading-4 text-muted-2"
          >
            {dica}
          </motion.p>
        ) : null}
      </AnimatePresence>
      {extra}
    </div>
  )
}
