import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { ClientLayout } from './ClientLayout'

function limpar() {
  useAuthStore.setState({ adminToken: null, admin: null })
}

function renderLayout() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<ClientLayout />}>
          <Route path="/" element={<div>PÁGINA_PÚBLICA</div>} />
        </Route>
        <Route path="/admin/login" element={<div>LOGIN_ADMIN</div>} />
        <Route path="/admin" element={<div>PAINEL_ADMIN</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ClientLayout', () => {
  beforeEach(limpar)
  afterEach(() => {
    limpar()
    vi.unstubAllGlobals()
  })

  it('sem sessão mostra Área administrativa e abre diretamente o login', async () => {
    const user = userEvent.setup()
    renderLayout()

    expect(screen.queryByRole('button', { name: /painel admin/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /área administrativa/i }))
    expect(screen.getByText('LOGIN_ADMIN')).toBeInTheDocument()
  })

  it('só mostra Painel admin depois que o backend valida a sessão', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' }),
    }))
    useAuthStore.setState({ adminToken: 'valido', admin: { id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' } })
    const user = userEvent.setup()
    renderLayout()

    expect(screen.getByRole('button', { name: /área administrativa/i })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /painel admin/i })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /painel admin/i }))
    expect(screen.getByText('PAINEL_ADMIN')).toBeInTheDocument()
  })
})
