import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AdminTopbar } from './AdminTopbar'
import { useAuthStore } from '@/store/auth-store'
import { useSessionStore } from '@/store/session-store'

// jsdom não implementa estes; o Radix DropdownMenu usa ao abrir.
beforeEach(() => {
  Element.prototype.hasPointerCapture = vi.fn() as unknown as Element['hasPointerCapture']
  Element.prototype.releasePointerCapture = vi.fn() as unknown as Element['releasePointerCapture']
  Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView']
})

function renderTopbar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AdminTopbar />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AdminTopbar — troca de perfil só em demo', () => {
  beforeEach(() => {
    useAuthStore.setState({
      adminToken: 't',
      admin: { id: 1, nome: 'Camila Duarte', email: 'c@x.com', perfil: 'recepcao' },
      clienteToken: null,
      cliente: null,
      platformToken: null,
      platform: null,
    })
    useSessionStore.setState({ perfil: 'recepcao' })
  })
  afterEach(() => vi.unstubAllEnvs())

  it('em produção não expõe o seletor de perfil (apenas "Sair da conta")', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    const user = userEvent.setup()
    renderTopbar()

    await user.click(screen.getByRole('button', { name: /Camila Duarte/ }))

    expect(await screen.findByText('Sair da conta')).toBeInTheDocument()
    expect(screen.queryByText('Demonstrar perfil de acesso')).toBeNull()
  })

  it('em demo expõe o seletor de perfil', async () => {
    vi.stubEnv('VITE_API_URL', '')
    const user = userEvent.setup()
    renderTopbar()

    await user.click(screen.getByRole('button', { name: /Camila Duarte/ }))

    expect(await screen.findByText('Demonstrar perfil de acesso')).toBeInTheDocument()
  })
})
