import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { SUBSCRIPTION_INACTIVE_EVENT } from '@/lib/http'
import { stubBrowserApis } from '@/features/landing/test-utils'
import { AdminLayout } from './AdminLayout'

type Situacao = { access: boolean; reason: string | null; graceEndsAt: string | null; canManage: boolean }

const LIBERADO: Situacao = { access: true, reason: null, graceEndsAt: null, canManage: true }
const SUSPENSO_DONO: Situacao = { access: false, reason: 'suspended_financial', graceEndsAt: null, canManage: true }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let situacoes: Situacao[] = []
let chamadas: string[] = []

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      chamadas.push(url)
      if (url.includes('/api/billing/status')) return json(situacoes.length > 1 ? situacoes.shift() : situacoes[0])
      if (url.includes('/api/barbearia')) return json({ nome: 'Navalha', endereco: '' })
      if (url.includes('/api/rede/unidades')) return json({ rede: null, unidades: [] })
      return json([])
    }),
  )
}

function renderPainel(inicio: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[inicio]}>
        <Routes>
          <Route path="/admin" element={<AdminLayout />}>
            <Route path="agenda" element={<div>TELA_AGENDA</div>} />
            <Route path="faturas" element={<div>TELA_FATURAS</div>} />
          </Route>
          <Route path="/admin/login" element={<div>LOGIN</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return qc
}

describe('AdminLayout — mensalidade', () => {
  beforeEach(() => {
    stubBrowserApis({ reducedMotion: true })
    chamadas = []
    seedAuthState({ adminToken: 't', admin: { id: 1, nome: 'Dono', email: 'd@x.com', perfil: 'dono' } })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    seedAuthState({ adminToken: null, admin: null })
  })

  it('dono restrito: URL direta vai para Faturas sem montar o painel nem buscar dados dele', async () => {
    situacoes = [SUSPENSO_DONO]
    stubFetch()
    renderPainel('/admin/agenda')

    expect(screen.getByText('Carregando o painel…')).toBeInTheDocument()
    expect(await screen.findByText('TELA_FATURAS')).toBeInTheDocument()
    expect(screen.getByText('Painel restrito')).toBeInTheDocument()
    expect(screen.queryByText('TELA_AGENDA')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Menu do painel' })).not.toBeInTheDocument()
    expect(chamadas.some((u) => /notificacoes|barbearia|dashboard/.test(u))).toBe(false)
  })

  it('equipe sem permissão: aviso para falar com o dono, sem área de Faturas', async () => {
    situacoes = [{ ...SUSPENSO_DONO, canManage: false }]
    stubFetch()
    renderPainel('/admin/agenda')

    expect(await screen.findByText('Painel temporariamente indisponível')).toBeInTheDocument()
    expect(screen.getByText(/Peça ao dono para regularizar/)).toBeInTheDocument()
    expect(screen.queryByText('TELA_FATURAS')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sair/ })).toBeInTheDocument()
  })

  it('recusa por assinatura inativa reavalia e restringe; regularizar libera sem novo login', async () => {
    situacoes = [LIBERADO, SUSPENSO_DONO, LIBERADO]
    stubFetch()
    const qc = renderPainel('/admin/agenda')

    expect(await screen.findByText('TELA_AGENDA')).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new CustomEvent(SUBSCRIPTION_INACTIVE_EVENT))
    })
    expect(await screen.findByText('Painel restrito')).toBeInTheDocument()
    expect(screen.getByText('TELA_FATURAS')).toBeInTheDocument()

    // Pagamento confirmado → Faturas invalida a situação → painel completo volta.
    await act(() => qc.invalidateQueries({ queryKey: ['billing-status'] }))
    await waitFor(() => expect(screen.queryByText('Painel restrito')).not.toBeInTheDocument())
    expect(screen.getByText('TELA_FATURAS')).toBeInTheDocument()
    expect(useAuthStore.getState().adminToken).toBe('t')
  })
})
