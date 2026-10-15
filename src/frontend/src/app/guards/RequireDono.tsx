import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { EmptyState } from '@/components/shared/EmptyState'
import { useAuthStore } from '@/store/auth-store'

/**
 * Área só do dono (ex.: Faturas). Decide pelo papel da sessão autenticada
 * (validada em /api/auth/me), nunca pelo perfil visual do painel. O backend
 * aplica a mesma regra (tenant_staff:dono).
 */
export function RequireDono({
  children,
  description = 'Somente o dono da barbearia gerencia a mensalidade e as faturas da plataforma.',
}: {
  children: ReactNode
  /** O que explica a área (o padrão é o das Faturas). */
  description?: string
}) {
  const perfil = useAuthStore((s) => s.admin?.perfil)
  if (perfil !== 'dono') {
    return (
      <EmptyState
        icon={Lock}
        title="Área exclusiva do dono"
        description={description}
      />
    )
  }
  return <>{children}</>
}
