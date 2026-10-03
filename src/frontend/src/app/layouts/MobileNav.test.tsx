import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useUIStore } from '@/store/ui-store'
import { AdminTopbar } from './AdminTopbar'
import { AdminMobileNav } from './AdminSidebar'
import { PlatformMobileBar } from './PlatformSidebar'

/** Simula a largura do aparelho para o matchMedia usado pelos layouts. */
function definirCelular(celular: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: celular && q.includes('max-width: 767px'),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

function renderCom(ui: React.ReactNode, rota = '/admin') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[rota]}>
        <Routes>
          <Route path="*" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  useUIStore.setState({ mobileNavOpen: false, sidebarCollapsed: false })
})

describe('Painel da barbearia no celular', () => {
  it('o botão do topo abre a gaveta com o menu, que fecha ao escolher uma tela', async () => {
    definirCelular(true)
    const user = userEvent.setup()
    renderCom(
      <>
        <AdminTopbar />
        <AdminMobileNav perfil="dono" />
      </>,
    )

    await user.click(screen.getByRole('button', { name: 'Abrir menu' }))
    const gaveta = await screen.findByRole('dialog', { name: 'Menu do painel' })
    await user.click(within(gaveta).getByRole('link', { name: 'Agenda' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Menu do painel' })).not.toBeInTheDocument())
  })

  it('"Ver como cliente" e a conta continuam acessíveis só com ícones', () => {
    definirCelular(true)
    renderCom(<AdminTopbar />)
    expect(screen.getByRole('button', { name: 'Ver como cliente' })).toBeInTheDocument()
  })

  it('no tablet/desktop o mesmo botão recolhe o menu lateral (sem gaveta)', async () => {
    definirCelular(false)
    const user = userEvent.setup()
    renderCom(<AdminTopbar />)

    await user.click(screen.getByRole('button', { name: 'Alternar menu lateral' }))
    expect(useUIStore.getState().sidebarCollapsed).toBe(true)
    expect(useUIStore.getState().mobileNavOpen).toBe(false)
  })
})

describe('Painel da plataforma no celular', () => {
  it('a barra superior abre a gaveta com a navegação e o "Sair"', async () => {
    const user = userEvent.setup()
    renderCom(<PlatformMobileBar />, '/platform')

    await user.click(screen.getByRole('button', { name: 'Abrir menu' }))
    const gaveta = await screen.findByRole('dialog', { name: 'Menu da plataforma' })
    expect(within(gaveta).getByRole('link', { name: 'Tenants' })).toHaveAttribute('href', '/platform/tenants')
    expect(within(gaveta).getByRole('button', { name: 'Sair' })).toBeInTheDocument()

    await user.click(within(gaveta).getByRole('button', { name: 'Fechar menu' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Menu da plataforma' })).not.toBeInTheDocument())
  })
})
