import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { ClientLayout } from './ClientLayout'

function limpar() {
  act(() => {
    useAuthStore.setState({ adminToken: null, admin: null, clienteToken: null, cliente: null })
  })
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

  it('não exibe acesso administrativo na visão pública do cliente', () => {
    renderLayout()

    expect(screen.queryByRole('button', { name: /painel admin/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /área administrativa/i })).not.toBeInTheDocument()
  })

  it('não exibe o atalho quando existe somente a sessão administrativa', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' }),
    }))
    useAuthStore.setState({ adminToken: 'valido', admin: { id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' } })
    renderLayout()

    expect(screen.queryByRole('button', { name: /painel admin/i })).not.toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('mostra Painel admin quando o administrador também está logado como cliente', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' }),
    }))
    useAuthStore.setState({
      adminToken: 'valido',
      admin: { id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' },
      clienteToken: 'cliente-valido',
      cliente: {
        id: 'c1',
        nome: 'Cliente',
        email: 'cliente@x.com',
        clienteDesde: '2026-01-01',
        visitas: 0,
        faltas: 0,
        fidelidadeSelos: 0,
        creditos: 0,
      },
    })
    const user = userEvent.setup()
    renderLayout()

    await waitFor(() => expect(screen.getByRole('button', { name: /painel admin/i })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /painel admin/i }))
    expect(screen.getByText('PAINEL_ADMIN')).toBeInTheDocument()
  })
})
