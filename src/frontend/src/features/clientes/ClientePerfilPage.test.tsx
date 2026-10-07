import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { stubBrowserApis } from '@/features/landing/test-utils'
import type { Perfil } from '@/types/domain'
import { ClientePerfilPage } from './ClientePerfilPage'

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const CLIENTE = { id: 'c1', nome: 'Thiago Prado', telefone: '(31) 99999-9999', clienteDesde: '2024-01-01', visitas: 3, faltas: 0, fidelidadeSelos: 2, creditos: 0 }
let urls: string[] = []

function renderComo(perfil: Perfil) {
  useAuthStore.setState({ adminToken: 't', admin: { id: 1, nome: 'Equipe', email: 'e@x.com', perfil } })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url)
    if (url.includes('/api/clientes/c1/extrato')) {
      return json({
        resumo: { desde: '2025-10-01', pago: '50.00', estornado: '0.00', liquido: '50.00', emAberto: { quantidade: 0, valor: '0.00' } },
        data: [{ id: 'pag_1', tipo: 'servico', titulo: 'Corte degradê', detalhe: null, valor: '50.00', sentido: 'saida', status: 'pago', metodo: 'pix', data: '2026-10-01T15:00:00Z', vencimento: null, partes: [] }],
        meta: { currentPage: 1, lastPage: 1, perPage: 20, total: 1 },
      })
    }
    if (url.includes('/api/clientes/c1')) return json(CLIENTE)
    if (url.includes('/api/barbearia')) return json({ nome: 'Navalha' })
    return json([])
  }))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/admin/clientes/c1']}>
        <Routes>
          <Route path="/admin/clientes/:id" element={<ClientePerfilPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ClientePerfilPage — extrato no painel', () => {
  beforeEach(() => {
    stubBrowserApis({ reducedMotion: true })
    urls = []
    window.history.pushState({}, '', '/admin/clientes/c1')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    useAuthStore.setState({ adminToken: null, admin: null })
  })

  it.each(['dono', 'gerente', 'recepcao'] as Perfil[])('%s vê o extrato financeiro do cliente', async (perfil) => {
    renderComo(perfil)
    expect(await screen.findByRole('heading', { name: 'Extrato financeiro' })).toBeInTheDocument()
    expect(await screen.findByText('Corte degradê')).toBeInTheDocument()
    expect(screen.getByText('Total gasto nos últimos 12 meses')).toBeInTheDocument()
  })

  it('barbeiro não vê nem consulta o extrato', async () => {
    renderComo('barbeiro')
    expect(await screen.findByText('Thiago Prado')).toBeInTheDocument()
    await waitFor(() => expect(urls.some((u) => u.includes('/api/clientes/c1'))).toBe(true))
    expect(screen.queryByRole('heading', { name: 'Extrato financeiro' })).not.toBeInTheDocument()
    expect(urls.some((u) => u.includes('/extrato'))).toBe(false)
  })
})
