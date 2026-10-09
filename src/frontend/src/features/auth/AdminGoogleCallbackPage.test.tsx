import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AdminGoogleCallbackPage } from './AdminGoogleCallbackPage'

const api = vi.hoisted(() => ({ meAdminComToken: vi.fn() }))
vi.mock('./api', () => api)

function renderPage() {
  const qc = new QueryClient()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/admin/login/google']}>
        <Routes>
          <Route path="/admin/login/google" element={<AdminGoogleCallbackPage />} />
          <Route path="/admin" element={<div>painel aberto</div>} />
          <Route path="/admin/login" element={<div>tela de login</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AdminGoogleCallbackPage', () => {
  afterEach(() => {
    vi.clearAllMocks()
    window.history.replaceState(null, '', '/')
  })

  it('abre o painel com o token do fragmento e apaga o fragmento', async () => {
    api.meAdminComToken.mockResolvedValueOnce({ id: 1, nome: 'Dona', email: 'dona@x.com', perfil: 'dono' })
    window.history.replaceState(null, '', '/admin/login/google#token=tok-123')
    renderPage()

    expect(await screen.findByText('painel aberto')).toBeInTheDocument()
    expect(api.meAdminComToken).toHaveBeenCalledWith('tok-123')
    expect(window.location.hash).toBe('')
  })

  it('sem token volta ao login com aviso', async () => {
    window.history.replaceState(null, '', '/admin/login/google')
    renderPage()

    expect(await screen.findByText('tela de login')).toBeInTheDocument()
    expect(api.meAdminComToken).not.toHaveBeenCalled()
  })
})
