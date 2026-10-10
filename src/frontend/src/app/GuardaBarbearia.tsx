import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Store } from 'lucide-react'
import { useBarbearia } from '@/features/configuracoes/api'
import { ApiError } from '@/lib/http'
import { useEmPreparacao } from '@/features/booking/useEmPreparacao'
import { AparenciaDoSite } from '@/features/booking/AparenciaDoSite'

/**
 * Barbearia suspensa/inativa: o backend responde 403 a toda a API do tenant.
 * Em vez de telas quebradas, a vitrine mostra um aviso claro.
 */
export function GuardaBarbearia({ children }: { children: ReactNode }) {
  const { error } = useBarbearia()
  if (error instanceof ApiError && error.status === 403) return <BarbeariaIndisponivel />
  return <>{children}</>
}

/**
 * Telas do cliente fora do layout do site (entrar, cadastrar, recuperar senha):
 * com a barbearia em preparação, voltam para o Início. Redefinir senha e o
 * painel continuam abertos — o dono precisa deles para configurar.
 */
export function ExigeSiteNoAr({ children }: { children: ReactNode }) {
  const { emPreparacao } = useEmPreparacao()
  if (emPreparacao) return <Navigate to="/" replace />
  return (
    <>
      <AparenciaDoSite />
      {children}
    </>
  )
}

function BarbeariaIndisponivel() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[repeating-linear-gradient(135deg,var(--hero-a)_0_14px,var(--hero-b)_14px_28px)] px-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="max-w-md rounded-2xl border border-border bg-surface-2/95 p-8 text-center shadow-xl"
      >
        <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-full border-[1.5px] border-gold/60 text-gold">
          <Store className="size-6" />
        </div>
        <h1 className="font-display text-2xl text-ink">Barbearia indisponível</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Esta barbearia não está atendendo pelo app no momento. Para agendar, fale diretamente com ela.
        </p>
      </motion.div>
    </div>
  )
}
