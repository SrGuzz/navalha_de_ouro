import { seedAuthState } from '@/test/auth-fixture'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { Cliente } from '@/types/domain'
import { useAuthStore } from '@/store/auth-store'
import { RequireAdmin } from './RequireAdmin'
import { RequireCliente } from './RequireCliente'
import { RequirePlatformAdmin } from './RequirePlatformAdmin'
import { RequireTelefone } from './RequireTelefone'

const cliente: Cliente = {
  id: 'c1',
  nome: 'Thiago',
  telefone: '(11) 98712-4432',
  email: 't@x.com',
  clienteDesde: '2023-03-12',
  visitas: 1,
  faltas: 0,
  fidelidadeSelos: 0,
  creditos: 0,
}

function limpar() {
  seedAuthState({
    adminToken: null,
    admin: null,
    clienteToken: null,
    cliente: null,
    platformToken: null,
    platform: null,
  })
}

function renderRoute(initial: string, guard: React.ReactElement, protPath: string, protLabel: string) {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route element={guard}>
          <Route path={protPath} element={<div>{protLabel}</div>} />
        </Route>
        <Route path="/admin/login" element={<div>ADMIN_LOGIN</div>} />
        <Route path="/login" element={<div>CLIENTE_LOGIN</div>} />
        <Route path="/platform/login" element={<div>PLATFORM_LOGIN</div>} />
        <Route path="/conta" element={<div>CONTA</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('guards de rota', () => {
  beforeEach(limpar)
  afterEach(() => {
    limpar()
    vi.unstubAllGlobals()
  })

  it('StrictMode consome o handoff uma vez e valida a sessão antes do painel', async () => {
    const user = {id: 1, nome: 'Gestor', email: 'g@test.com', perfil: 'dono'}
    const fetch = vi.fn(async (path: string) => new Response(JSON.stringify(path.endsWith('/handoff') ? {token: 'handoff', user} : user), {headers: {'Content-Type': 'application/json'}}))
    vi.stubGlobal('fetch', fetch)
    render(<StrictMode><MemoryRouter initialEntries={['/admin?onboarding_handoff=one-use']}><Routes><Route element={<RequireAdmin />}><Route path="/admin" element={<div>PAINEL</div>} /></Route></Routes></MemoryRouter></StrictMode>)
    expect(await screen.findByText('PAINEL')).toBeInTheDocument()
    expect(fetch.mock.calls.filter(([path]) => path.endsWith('/handoff'))).toHaveLength(1)
    expect(useAuthStore.getState().adminToken).toBe('handoff')
  })

  it('RequireAdmin sem sessão → redireciona ao login do painel', () => {
    renderRoute('/admin/agenda', <RequireAdmin />, '/admin/agenda', 'PAINEL')
    expect(screen.getByText('ADMIN_LOGIN')).toBeInTheDocument()
    expect(screen.queryByText('PAINEL')).not.toBeInTheDocument()
  })

  it('RequireAdmin com sessão válida → só renderiza após confirmar no backend', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' }),
    }))
    seedAuthState({ adminToken: 't', admin: { id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' } })
    renderRoute('/admin/agenda', <RequireAdmin />, '/admin/agenda', 'PAINEL')
    expect(screen.getByText('Validando sua sessão…')).toBeInTheDocument()
    expect(screen.queryByText('PAINEL')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('PAINEL')).toBeInTheDocument())
    expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/auth/me'), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer t' }),
    }))
  })

  it('RequireAdmin com sessão expirada → limpa os dados e abre o login sem exibir o painel', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    seedAuthState({ adminToken: 'expirado', admin: { id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' } })
    renderRoute('/admin/agenda', <RequireAdmin />, '/admin/agenda', 'PAINEL')

    expect(screen.queryByText('PAINEL')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('ADMIN_LOGIN')).toBeInTheDocument())
    expect(useAuthStore.getState().admin).toBeNull()
    expect(useAuthStore.getState().adminToken).toBeNull()
  })

  it('RequireCliente sem sessão → login do cliente', () => {
    renderRoute('/conta-protegida', <RequireCliente />, '/conta-protegida', 'AREA_CLIENTE')
    expect(screen.getByText('CLIENTE_LOGIN')).toBeInTheDocument()
  })

  it('RequireCliente com sessão → renderiza a área', () => {
    seedAuthState({ clienteToken: 't', cliente })
    renderRoute('/conta-protegida', <RequireCliente />, '/conta-protegida', 'AREA_CLIENTE')
    expect(screen.getByText('AREA_CLIENTE')).toBeInTheDocument()
  })

  it('RequirePlatformAdmin sem sessão → login da plataforma', () => {
    renderRoute('/platform/tenants', <RequirePlatformAdmin />, '/platform/tenants', 'PLATFORM')
    expect(screen.getByText('PLATFORM_LOGIN')).toBeInTheDocument()
  })

  it('RequireTelefone: cliente sem telefone → manda completar na conta', () => {
    seedAuthState({ clienteToken: 't', cliente: { ...cliente, telefone: '' } })
    renderRoute('/agendar', <RequireTelefone />, '/agendar', 'AGENDAR')
    expect(screen.getByText('CONTA')).toBeInTheDocument()
    expect(screen.queryByText('AGENDAR')).not.toBeInTheDocument()
  })

  it('RequireTelefone: cliente com telefone → deixa agendar', () => {
    seedAuthState({ clienteToken: 't', cliente })
    renderRoute('/agendar', <RequireTelefone />, '/agendar', 'AGENDAR')
    expect(screen.getByText('AGENDAR')).toBeInTheDocument()
  })
})
