import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { useBarbearia } from '@/features/configuracoes/api'

/**
 * Layout compartilhado das telas de autenticação (login cliente/painel/plataforma,
 * cadastro, esqueci/redefinir senha). Split-screen no desktop/tablet — arte com a
 * marca à esquerda + formulário à direita — colapsando para uma coluna no celular
 * (a arte vira uma faixa no topo). Cada tela injeta seu próprio formulário em
 * `children`; a arte só muda pelo `arteSubtitulo`.
 *
 * A marca exibida é o NOME DA BARBEARIA (tenant) — cada subdomínio mostra o seu.
 * A plataforma (que não é tenant) passa `marca` fixo; nesse caso não buscamos a
 * barbearia (evita um 404 no host da plataforma).
 *
 * Cores só por variáveis do tema: no site da barbearia seguem o tema escolhido
 * (claro/escuro); no painel e na plataforma ficam no escuro padrão.
 */
export function AuthLayout({ marca, arteSubtitulo, children }: { marca?: string; arteSubtitulo: string; children: ReactNode }) {
  const { data: barbearia, isError } = useBarbearia(!marca)
  // Enquanto o nome da barbearia carrega, um placeholder neutro (nunca o nome
  // de outra marca).
  const nome = (marca ?? barbearia?.nome ?? (isError ? 'Barbearia' : '')).trim()
  const inicial = (nome.match(/[\p{L}\p{N}]/u)?.[0] ?? '').toUpperCase()

  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      {/* Arte / marca (nome do tenant) */}
      <div className="relative flex items-center justify-center overflow-hidden bg-[repeating-linear-gradient(135deg,var(--hero-a)_0_14px,var(--hero-b)_14px_28px)] px-6 py-12 md:flex-[1.1] md:py-0">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center"
        >
          <div className="mx-auto mb-4 flex size-19 items-center justify-center rounded-full border-[1.5px] border-gold font-display text-3xl text-gold">
            {inicial}
          </div>
          {nome ? (
            <div className="mx-auto max-w-[420px] font-display text-[28px] tracking-[0.14em] text-ink uppercase sm:text-[34px]">{nome}</div>
          ) : (
            <div className="mx-auto h-9 w-56 animate-pulse rounded bg-highlight" aria-label="Carregando" />
          )}
          <div className="mt-2 text-[11px] tracking-[0.3em] text-muted-foreground uppercase sm:text-xs">{arteSubtitulo}</div>
        </motion.div>
      </div>

      {/* Formulário */}
      <div className="flex flex-1 items-center justify-center border-t border-site-line bg-site-surface p-6 sm:p-8 md:border-t-0 md:border-l">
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
