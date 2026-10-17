import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/lib/http'
import { useAuthStore } from '@/store/auth-store'
import { useSessionStore } from '@/store/session-store'
import { AdminTopbar } from './AdminTopbar'

const h = vi.hoisted(() => ({ salvar: vi.fn(), erro: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ logoutAdmin: vi.fn(), salvarModoDoPainel: (m: string) => h.salvar(m) }))
vi.mock('@/features/notificacoes/api', () => ({ useNotificacoes: () => ({ data: [] }) }))
vi.mock('sonner', () => ({ toast: { error: (m: string) => h.erro(m), success: vi.fn() } }))

// jsdom não implementa estes; o Radix DropdownMenu usa ao abrir.
beforeEach(() => {
  Element.prototype.hasPointerCapture = vi.fn() as unknown as Element['hasPointerCapture']
  Element.prototype.releasePointerCapture = vi.fn() as unknown as Element['releasePointerCapture']
  Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView']
})

function abrir() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AdminTopbar />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AdminTopbar — modo do painel de cada pessoa', () => {
  beforeEach(() => {
    seedAuthState({ adminToken: 't', admin: { id: 1, nome: 'Camila Duarte', email: 'c@x.com', perfil: 'gerente', temaPainel: 'escuro' } })
    useSessionStore.setState({ perfil: 'gerente' })
  })
  afterEach(() => vi.clearAllMocks())

  it('trocar para claro muda na hora e grava na conta', async () => {
    h.salvar.mockResolvedValue({ id: 1, nome: 'Camila Duarte', email: 'c@x.com', perfil: 'gerente', temaPainel: 'claro' })
    const user = userEvent.setup()
    abrir()

    await user.click(screen.getByRole('button', { name: /Camila Duarte/ }))
    expect(screen.getByText('Modo do painel')).toBeInTheDocument()
    expect(screen.getByRole('menuitemradio', { name: 'Escuro' })).toHaveAttribute('aria-checked', 'true')
    await user.click(screen.getByRole('menuitemradio', { name: 'Claro' }))

    expect(useAuthStore.getState().admin?.temaPainel).toBe('claro')
    expect(h.salvar).toHaveBeenCalledWith('claro')
  })

  it('se não salvar, volta ao modo anterior e avisa', async () => {
    h.salvar.mockRejectedValue(new ApiError(503, 'Serviço indisponível'))
    const user = userEvent.setup()
    abrir()

    await user.click(screen.getByRole('button', { name: /Camila Duarte/ }))
    await user.click(screen.getByRole('menuitemradio', { name: /Automático/ }))

    await waitFor(() => expect(useAuthStore.getState().admin?.temaPainel).toBe('escuro'))
    expect(h.erro).toHaveBeenCalled()
  })
})
