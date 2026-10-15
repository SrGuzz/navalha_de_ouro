import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { AdminSidebar } from './AdminSidebar'

const h = vi.hoisted(() => ({ acesso: undefined as { pode: boolean } | undefined, habilitado: [] as boolean[] }))
vi.mock('@/features/rede/api', () => ({
  useAcessoConsolidado: (enabled: boolean) => {
    h.habilitado.push(enabled)
    return { data: enabled ? h.acesso : undefined }
  },
}))
vi.mock('@/features/configuracoes/api', () => ({ useBarbearia: () => ({ data: { nome: 'Premium Centro' } }) }))

function renderMenu(perfil: 'dono' | 'gerente') {
  useAuthStore.setState({ adminToken: 't', admin: { id: 1, nome: 'Ricardo', email: 'r@x.com', perfil } })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/admin']}>
        <AdminSidebar perfil={perfil} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.acesso = undefined
  h.habilitado = []
})
afterEach(() => useAuthStore.setState({ adminToken: null, admin: null }))

describe('Menu do painel — Rede', () => {
  it('aparece para o dono com acesso liberado, logo depois de Relatórios', () => {
    h.acesso = { pode: true }
    renderMenu('dono')

    const links = screen.getAllByRole('link').map((l) => l.textContent)
    expect(screen.getByRole('link', { name: 'Rede' })).toHaveAttribute('href', '/admin/rede')
    expect(links[links.indexOf('Relatórios') + 1]).toBe('Rede')
  })

  it('não aparece para o dono sem acesso', () => {
    h.acesso = { pode: false }
    renderMenu('dono')
    expect(screen.getByRole('link', { name: 'Relatórios' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Rede' })).not.toBeInTheDocument()
  })

  it('outros perfis nem perguntam ao servidor', () => {
    h.acesso = { pode: true }
    renderMenu('gerente')
    expect(screen.queryByRole('link', { name: 'Rede' })).not.toBeInTheDocument()
    expect(h.habilitado.every((e) => e === false)).toBe(true)
  })
})
