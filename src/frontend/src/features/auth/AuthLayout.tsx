import type { ReactNode } from 'react'
import { motion } from 'framer-motion'

/**
 * Layout compartilhado das telas de autenticação (login cliente/painel/plataforma,
 * cadastro, esqueci/redefinir senha). Split-screen no desktop/tablet — arte com a
 * marca à esquerda + formulário à direita — colapsando para uma coluna no celular
 * (a arte vira uma faixa no topo). Cada tela injeta seu próprio formulário em
 * `children`; a arte só muda pelo `arteSubtitulo`.
 */
export function AuthLayout({ arteSubtitulo, children }: { arteSubtitulo: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#101010] md:flex-row">
      {/* Arte / marca */}
      <div className="relative flex items-center justify-center overflow-hidden bg-[repeating-linear-gradient(135deg,#181613_0_14px,#1d1a15_14px_28px)] px-6 py-12 md:flex-[1.1] md:py-0">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center"
        >
          <div className="mx-auto mb-4 flex size-19 items-center justify-center rounded-full border-[1.5px] border-gold font-display text-3xl text-gold">
            N
          </div>
          <div className="font-display text-[30px] tracking-[0.14em] text-ink sm:text-[34px]">NAVALHA DE OURO</div>
          <div className="mt-2 text-[11px] tracking-[0.3em] text-[#8d8676] uppercase sm:text-xs">{arteSubtitulo}</div>
        </motion.div>
      </div>

      {/* Formulário */}
      <div className="flex flex-1 items-center justify-center border-t border-[#232323] bg-[#141414] p-6 sm:p-8 md:border-t-0 md:border-l">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="w-full max-w-[360px]"
        >
          {children}
        </motion.div>
      </div>
    </div>
  )
}
