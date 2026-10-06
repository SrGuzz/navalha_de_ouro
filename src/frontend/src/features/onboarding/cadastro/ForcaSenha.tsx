import { AnimatePresence, motion } from 'framer-motion'
import { Check, Circle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { forcaSenha } from './validacao'

const COR_NIVEL = ['bg-border', 'bg-red-soft', 'bg-amber', 'bg-gold', 'bg-green']
const TEXTO_NIVEL = ['', 'text-red-soft', 'text-amber', 'text-gold', 'text-green']

/** Medidor de força + checklist que vai marcando conforme a senha é digitada. */
export function ForcaSenha({ senha }: { senha: string }) {
  const { nivel, rotulo, requisitos } = forcaSenha(senha)

  return (
    <AnimatePresence initial={false}>
      {senha && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="overflow-hidden"
        >
          <div className="mt-2.5 flex items-center gap-2">
            <div className="flex flex-1 gap-1" aria-hidden>
              {[1, 2, 3, 4].map((i) => (
                <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                  <motion.span
                    className={cn('block h-full rounded-full', COR_NIVEL[nivel])}
                    initial={false}
                    animate={{ width: i <= nivel ? '100%' : '0%' }}
                    transition={{ duration: 0.3, delay: (i - 1) * 0.04 }}
                  />
                </span>
              ))}
            </div>
            <span className={cn('w-16 text-right text-[11.5px] font-medium', TEXTO_NIVEL[nivel])} aria-live="polite">
              {rotulo}
            </span>
          </div>
          <ul className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-2" aria-label="Requisitos da senha">
            {requisitos.map((r) => (
              <li
                key={r.chave}
                className={cn(
                  'flex items-center gap-1.5 text-[11.5px] transition-colors duration-200',
                  r.ok ? 'text-green' : 'text-muted-2',
                )}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={r.ok ? 'ok' : 'pendente'}
                    initial={{ scale: 0.3, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.3, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                    className="flex"
                  >
                    {r.ok ? <Check className="size-3.5" strokeWidth={3} /> : <Circle className="size-3" />}
                  </motion.span>
                </AnimatePresence>
                <span>{r.texto}</span>
                <span className="sr-only">{r.ok ? '(atendido)' : '(pendente)'}</span>
              </li>
            ))}
          </ul>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
