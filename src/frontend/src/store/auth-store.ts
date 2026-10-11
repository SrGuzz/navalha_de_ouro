import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Cliente, Perfil } from '@/types/domain'
import type { TemaSite } from '@/lib/tema'

/** Usuário do painel administrativo (retornado pelo /api/auth/login). */
export interface AdminUser {
  id: string | number
  nome: string
  email: string
  perfil: Perfil
  barbeiroId?: string | null
  /** Modo do painel desta pessoa (escuro, claro ou automático). */
  temaPainel?: TemaSite
}

/** Super Admin da plataforma (retornado pelo /api/platform/auth/login). */
export interface PlatformUser {
  id: string | number
  nome: string
  email: string
  tipo: string
}

interface AuthState {
  /** Sessão do painel (admin/equipe). */
  adminToken: string | null
  admin: AdminUser | null
  /** Sessão da área do cliente. */
  clienteToken: string | null
  cliente: Cliente | null
  /** Sessão da PLATAFORMA (super admin). */
  platformToken: string | null
  platform: PlatformUser | null
  setAdmin: (token: string, admin: AdminUser) => void
  clearAdmin: () => void
  setCliente: (token: string, cliente: Cliente) => void
  clearCliente: () => void
  setPlatform: (token: string, platform: PlatformUser) => void
  clearPlatform: () => void
}

// Persistido no localStorage: recarregar a página mantém a sessão até o logout.
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      adminToken: null,
      admin: null,
      clienteToken: null,
      cliente: null,
      platformToken: null,
      platform: null,
      setAdmin: (adminToken, admin) => set({ adminToken, admin }),
      clearAdmin: () => set({ adminToken: null, admin: null }),
      setCliente: (clienteToken, cliente) => set({ clienteToken, cliente }),
      clearCliente: () => set({ clienteToken: null, cliente: null }),
      setPlatform: (platformToken, platform) => set({ platformToken, platform }),
      clearPlatform: () => set({ platformToken: null, platform: null }),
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
  const { adminToken, clienteToken, platformToken } = useAuthStore.getState()
  const path = typeof window !== 'undefined' ? window.location.pathname : ''
  if (path.startsWith('/platform')) return platformToken
  if (path.startsWith('/admin')) return adminToken
  return clienteToken
}
