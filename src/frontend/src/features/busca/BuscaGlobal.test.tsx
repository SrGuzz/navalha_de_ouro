import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { useSessionStore } from '@/store/session-store'
import { BuscaGlobal } from './BuscaGlobal'
import type { ResultadoBusca } from './api'

const RESULTADO: ResultadoBusca = {
  termo: 'thiago',
  clientes: [{ id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', email: 'thiago@exemplo.com', bloqueado: false }],
  agendamentos: [
    { id: 'a9', data: '2030-03-05', inicioMin: 600, clienteNome: 'Thiago Prado', servicoNome: 'Corte', barbeiroNome: 'Rafael', status: 'agendado' },
  ],
  comandas: [{ id: 'cd1', numero: '#0147', clienteId: 'c1', clienteNome: 'Thiago Prado', barbeiroNome: 'Rafael', status: 'aberta', fechadaEm: null }],
}

let pedidos: string[] = []
let resposta: (q: string) => ResultadoBusca = () => RESULTADO

function OndeEstou() {
  const l = useLocation()
  return <div data-testid="local">{l.pathname + l.search}</div>
}

function renderBusca() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/admin']}>
        <BuscaGlobal />
        <Routes>
          <Route path="*" element={<OndeEstou />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const local = () => screen.getByTestId('local').textContent
const campo = () => screen.getByRole('combobox', { name: 'Buscar no painel' })

describe('BuscaGlobal — busca do topo do painel', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView']
    useSessionStore.setState({ perfil: 'dono' })
    pedidos = []
    resposta = () => RESULTADO
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(String(input), 'http://localhost')
        pedidos.push(url.pathname + url.search)
        return new Response(JSON.stringify(resposta(url.searchParams.get('q') ?? '')), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('abre pela barra e mostra as páginas do perfil antes de digitar', async () => {
    const user = userEvent.setup()
    renderBusca()

    await user.click(screen.getByRole('button', { name: 'Buscar cliente, agendamento ou comanda' }))
    expect(campo()).toHaveFocus()
    const paginas = screen.getByRole('group', { name: 'Páginas' })
    expect(within(paginas).getByRole('option', { name: /Configurações/ })).toBeInTheDocument()
    expect(screen.getByText(/Digite ao menos 2 letras/)).toBeInTheDocument()
    expect(pedidos).toHaveLength(0)
  })

  it('Ctrl+K abre de qualquer lugar e filtra as páginas sem acento', async () => {
    const user = userEvent.setup()
    renderBusca()

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.type(campo(), 'relatorio')
    const paginas = screen.getByRole('group', { name: 'Páginas' })
    expect(within(paginas).getByRole('option', { name: 'Relatórios' })).toBeInTheDocument()
    expect(within(paginas).queryByRole('option', { name: 'Agenda' })).not.toBeInTheDocument()
  })

  it('barbeiro só vê as páginas dele', async () => {
    useSessionStore.setState({ perfil: 'barbeiro' })
    const user = userEvent.setup()
    renderBusca()

    await user.click(screen.getByRole('button', { name: 'Buscar cliente, agendamento ou comanda' }))
    const paginas = screen.getByRole('group', { name: 'Páginas' })
    expect(within(paginas).getByRole('option', { name: /Minha agenda/ })).toBeInTheDocument()
    expect(within(paginas).queryByRole('option', { name: /Configurações/ })).not.toBeInTheDocument()
  })

  it('busca no servidor e agrupa clientes, agendamentos e comandas', async () => {
    const user = userEvent.setup()
    renderBusca()
    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    await user.type(campo(), 'thiago')

    const clientes = await screen.findByRole('group', { name: 'Clientes' })
    expect(within(clientes).getByRole('option', { name: /Thiago Prado.*\(11\) 98712-4432/ })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Agendamentos' })).getByRole('option', { name: /Corte.*10h.*Rafael/ })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Comandas' })).getByRole('option', { name: /Comanda #0147 — Thiago Prado.*Aberta/ })).toBeInTheDocument()
    // Espera parar de digitar: uma ida ao servidor só.
    expect(pedidos).toEqual(['/api/busca?q=thiago'])
  })

  it('setas escolhem e Enter abre o resultado no lugar certo', async () => {
    const user = userEvent.setup()
    renderBusca()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.type(campo(), 'thiago')
    await screen.findByRole('group', { name: 'Clientes' })

    // O primeiro resultado já vem marcado.
    expect(screen.getByRole('option', { name: /Thiago Prado.*98712/ })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('option', { name: /Corte.*10h/ })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Enter}')

    expect(local()).toBe('/admin/agenda?data=2030-03-05&agendamento=a9')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('comanda aberta leva ao caixa; cliente leva à ficha', async () => {
    const user = userEvent.setup()
    renderBusca()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.type(campo(), 'thiago')
    await user.click(await screen.findByRole('option', { name: /Comanda #0147/ }))
    expect(local()).toBe('/admin/caixa?comanda=cd1')

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await user.type(campo(), 'thiago')
    await user.click(await screen.findByRole('option', { name: /Thiago Prado.*98712/ }))
    expect(local()).toBe('/admin/clientes/c1')
  })

  it('sem resultado avisa; "/" abre quando não se está digitando', async () => {
    resposta = (q) => ({ termo: q, clientes: [], agendamentos: [], comandas: [] })
    const user = userEvent.setup()
    renderBusca()

    fireEvent.keyDown(document.body, { key: '/' })
    await user.type(campo(), 'zzzz')
    expect(await screen.findByText('Nenhum cliente, agendamento ou comanda encontrado para “zzzz”.')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})
