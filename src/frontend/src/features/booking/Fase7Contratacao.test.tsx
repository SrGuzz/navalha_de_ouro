import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import type { Cliente } from '@/types/domain'
import { CheckoutPage } from './CheckoutPage'
import { SubscriptionManagementPage } from './SubscriptionManagementPage'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const semVinculo = { vinculo: null, podeVincular: true, motivo: null, impedePlanoLocal: false }
const vinculo = { origemNome: 'Centro', planoNome: 'Clube Rede', status: 'bloqueado', motivo: 'Ciclo encerrado.', fimDoCicloPago: null, servicos: [] }
let getRede: () => Response | Promise<Response>
let assinaturas: unknown[]
let origem: object
let fetchMock: ReturnType<typeof vi.fn>

function montar(pagina: 'checkout' | 'conta') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[pagina === 'checkout' ? '/assinar/p1' : '/conta/assinaturas']}>
        <Routes>
          <Route path="/assinar/:planoId" element={<CheckoutPage />} />
          <Route path="/conta/assinaturas" element={<SubscriptionManagementPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Fase7: contratação exige estado conhecido da rede (hooks reais)', () => {
  beforeEach(async () => {
    seedAuthState({ clienteToken: 'token', cliente: { id: 'c1', nome: 'Cliente' } as Cliente })
    getRede = () => json(semVinculo)
    assinaturas = []
    origem = { disponivel: false, unidades: [] }
    fetchMock = vi.fn(async (input: string) => {
      const path = new URL(String(input), 'http://localhost').pathname
      if (path === '/api/rede/vinculo') return getRede()
      if (path === '/api/assinantes') return json(assinaturas)
      if (path === '/api/assinatura/rede') return json(origem)
      if (path === '/api/cartoes') return json([{ id: 'card1', brand: 'Visa', lastFour: '4242', expiryMonth: 12, expiryYear: 2030, holderName: 'CLIENTE', isDefault: false }])
      if (path === '/api/planos') return json([{ id: 'p1', nome: 'Ouro', precoMensal: 99, ciclo: 'mensal', servicosIncluidos: [], assinantesAtivos: 0 }])
      return json([])
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    await useAuthStore.getState().clearCliente()
  })

  it('Checkout: GET loading/500 não abre cartão nem contratação; retry libera após GET conhecido', async () => {
    let responder!: (r: Response) => void
    getRede = () => new Promise((resolve) => { responder = resolve })
    montar('checkout')
    expect(await screen.findByText('Verificando sua assinatura…')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Número do cartão')).not.toBeInTheDocument()
    await act(async () => { responder(json({ message: 'Consulta indisponível.' }, 500)) })
    const retry = await screen.findByRole('button', { name: 'Tentar novamente' })
    expect(screen.queryByRole('button', { name: /Assinar por/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    getRede = () => json(semVinculo)
    await userEvent.setup().click(retry)
    expect(await screen.findByRole('button', { name: /Assinar por/ })).toBeEnabled()
    expect(screen.getByRole('radio', { name: /Visa/ })).toBeInTheDocument()
  })

  it('Minha conta: GET loading/500 bloqueia Ver planos e todas as ações de cartão, com retry', async () => {
    let responder!: (r: Response) => void
    getRede = () => new Promise((resolve) => { responder = resolve })
    montar('conta')
    expect(await screen.findByRole('button', { name: 'Ver planos' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Adicionar/ })).toBeDisabled()
    expect(await screen.findByRole('button', { name: 'Tornar padrão' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Remover cartão/ })).toBeDisabled()
    await act(async () => { responder(json({ message: 'Consulta indisponível.' }, 500)) })
    const retry = await screen.findByRole('button', { name: 'Tentar novamente' })
    expect(screen.getByRole('button', { name: 'Ver planos' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Adicionar/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Tornar padrão' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Remover cartão/ })).toBeDisabled()
    getRede = () => json(semVinculo)
    await userEvent.setup().click(retry)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ver planos' })).toBeEnabled())
    expect(screen.getByRole('button', { name: /Adicionar/ })).toBeEnabled()
  })

  it.each([true, false])('Checkout: vínculo bloqueado usa somente impedePlanoLocal=%s', async (impedePlanoLocal) => {
    getRede = () => json({ ...semVinculo, vinculo, impedePlanoLocal })
    montar('checkout')
    if (impedePlanoLocal) {
      expect(await screen.findByText('Você já usa um plano da rede')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Assinar por/ })).not.toBeInTheDocument()
    } else {
      expect(await screen.findByRole('button', { name: /Assinar por/ })).toBeEnabled()
    }
  })

  it.each([true, false])('Minha conta: vínculo bloqueado usa somente impedePlanoLocal=%s', async (impedePlanoLocal) => {
    getRede = () => json({ ...semVinculo, vinculo, impedePlanoLocal })
    montar('conta')
    if (impedePlanoLocal) {
      expect(await screen.findByText(/Você usa o plano de outra unidade da rede/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Ver planos' })).not.toBeInTheDocument()
    } else {
      await waitFor(() => expect(screen.getByRole('button', { name: 'Ver planos' })).toBeEnabled())
      expect(await screen.findByText('Ciclo encerrado.')).toBeInTheDocument()
    }
  })

  it('renovação cancelada ainda consulta a origem e oferece o período pago em outra unidade', async () => {
    assinaturas = [{ id: 'as1', clienteId: 'c1', planoId: 'p1', planoNome: 'Ouro', status: 'cancelado' }]
    origem = {
      disponivel: true, assinaturaId: 'as1', planoNome: 'Ouro', motivo: null, fimDoCicloPago: '2026-10-31',
      unidades: [{ id: 'u2', nome: 'Norte', url: 'https://norte.exemplo.test/login', servicos: [], vinculado: false }],
    }
    montar('conta')
    expect(await screen.findByText('Usar o plano em outra unidade')).toBeInTheDocument()
    expect(screen.getByText(/vale para horários até 31\/10\/2026/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Norte' })).toBeEnabled()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/assinatura/rede'))).toBe(true)
  })
})
