import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { ClientLayout } from './ClientLayout'

const h = vi.hoisted(() => ({ emPreparacao: false, carregando: false }))
vi.mock('@/features/booking/useEmPreparacao', () => ({
  useEmPreparacao: () => ({ emPreparacao: h.emPreparacao, carregando: h.carregando }),
}))
vi.mock('@/features/booking/AparenciaDoSite', () => ({ AparenciaDoSite: () => null }))

function limpar() {
  act(() => {
    useAuthStore.setState({ adminToken: null, admin: null, clienteToken: null, cliente: null })
  })
}

function renderLayout(inicio = '/') {
  return render(
    <MemoryRouter initialEntries={[inicio]}>
      <Routes>
        <Route element={<ClientLayout />}>
          <Route path="/" element={<div>PÁGINA_PÚBLICA</div>} />
          <Route path="/agendar" element={<div>WIZARD</div>} />
          <Route path="/conta" element={<div>CONTA</div>} />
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
    h.emPreparacao = false
    h.carregando = false
  })

  it('barbearia em preparação: qualquer tela do cliente volta para o Início', () => {
    h.emPreparacao = true
    const { unmount } = renderLayout('/agendar')
    expect(screen.getByText('PÁGINA_PÚBLICA')).toBeInTheDocument()
    expect(screen.queryByText('WIZARD')).not.toBeInTheDocument()
    unmount()

    renderLayout('/conta')
    expect(screen.getByText('PÁGINA_PÚBLICA')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Agendar horário' })).not.toBeInTheDocument()
    // Só o aviso: sem logo nem menu no topo.
    expect(screen.queryByRole('navigation', { name: 'Navegação principal' })).not.toBeInTheDocument()
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
  })

  it('enquanto não sabe se a barbearia está pronta, não mostra o fluxo vazio', () => {
    h.carregando = true
    renderLayout('/agendar')
    expect(screen.getByRole('status', { name: 'Carregando' })).toBeInTheDocument()
    expect(screen.queryByText('WIZARD')).not.toBeInTheDocument()
  })

  it('barbearia pronta segue para a tela pedida', () => {
    renderLayout('/agendar')
    expect(screen.getByText('WIZARD')).toBeInTheDocument()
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
