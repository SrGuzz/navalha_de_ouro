import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Cliente, Perfil } from '@/types/domain'

/** Usuário do painel administrativo (retornado pelo /api/auth/login). */
export interface AdminUser {
  id: string | number
  nome: string
  email: string
  perfil: Perfil
  barbeiroId?: string | null
}

interface AuthState {
  /** Sessão do painel (admin/equipe). */
  adminToken: string | null
  admin: AdminUser | null
  /** Sessão da área do cliente. */
  clienteToken: string | null
  cliente: Cliente | null
  setAdmin: (token: string, admin: AdminUser) => void
  clearAdmin: () => void
  setCliente: (token: string, cliente: Cliente) => void
  clearCliente: () => void
}

// Persistido no localStorage: recarregar a página mantém a sessão até o logout.
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      adminToken: null,
      admin: null,
      clienteToken: null,
      cliente: null,
      setAdmin: (adminToken, admin) => set({ adminToken, admin }),
      clearAdmin: () => set({ adminToken: null, admin: null }),
      setCliente: (clienteToken, cliente) => set({ clienteToken, cliente }),
      clearCliente: () => set({ clienteToken: null, cliente: null }),
    }),
    { name: 'navalha-auth' },
  ),
)

/**
 * Token Bearer para anexar às requisições. Admin e cliente têm sessões
 * separadas; escolhemos pela rota atual — tudo sob /admin usa o token do admin,
 * o restante (área do cliente) usa o token do cliente.
 */
export function getAuthToken(): string | null {
  const { adminToken, clienteToken } = useAuthStore.getState()
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
    return adminToken
  }
  return clienteToken
}
