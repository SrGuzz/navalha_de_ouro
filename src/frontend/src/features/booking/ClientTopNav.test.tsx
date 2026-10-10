import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { PwaContext, PWA_PADRAO } from '@/pwa/context'
import { ClientTopNav } from './ClientTopNav'

const h = vi.hoisted(() => ({ emPreparacao: false }))
vi.mock('./useEmPreparacao', () => ({ useEmPreparacao: () => ({ emPreparacao: h.emPreparacao, carregando: false }) }))

function renderNav() {
  return render(
    <PwaContext.Provider value={{ ...PWA_PADRAO, nomeApp: 'Barbearia Teste' }}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<ClientTopNav />} />
          <Route path="/agendar" element={<div>WIZARD</div>} />
        </Routes>
      </MemoryRouter>
    </PwaContext.Provider>,
  )
}

afterEach(() => {
  act(() => useAuthStore.setState({ clienteToken: null, cliente: null }))
  h.emPreparacao = false
})

describe('ClientTopNav (área do cliente no desktop)', () => {
  it('visitante vê a marca da barbearia, navegação pública e "Entrar"', () => {
    renderNav()
    expect(screen.getByRole('link', { name: 'Barbearia Teste — início' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Serviços' })).toHaveAttribute('href', '/servicos')
    expect(screen.getByRole('link', { name: 'Planos' })).toHaveAttribute('href', '/planos')
    expect(screen.queryByRole('link', { name: 'Agendamentos' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login')
  })

  it('cliente logado vê "Agendamentos" e "Minha conta"', () => {
    act(() => useAuthStore.setState({ clienteToken: 't', cliente: { id: 'c1', nome: 'Thiago Prado' } as never }))
    renderNav()
    expect(screen.getByRole('link', { name: 'Agendamentos' })).toHaveAttribute('href', '/agendamentos')
    expect(screen.getByRole('link', { name: 'Minha conta' })).toHaveAttribute('href', '/conta')
    expect(screen.queryByRole('link', { name: 'Entrar' })).not.toBeInTheDocument()
  })

  it('barbearia em preparação: só o Início, sem agendar, entrar ou conta', () => {
    h.emPreparacao = true
    act(() => useAuthStore.setState({ clienteToken: 't', cliente: { id: 'c1', nome: 'Thiago Prado' } as never }))
    renderNav()
    expect(screen.getByRole('link', { name: 'Início' })).toHaveAttribute('href', '/')
    for (const nome of ['Serviços', 'Planos', 'Agendamentos', 'Minha conta', 'Entrar']) {
      expect(screen.queryByRole('link', { name: nome })).not.toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: 'Agendar horário' })).not.toBeInTheDocument()
  })

  it('"Agendar horário" abre o agendamento', async () => {
    const user = userEvent.setup()
    renderNav()
    await user.click(screen.getByRole('button', { name: 'Agendar horário' }))
    expect(await screen.findByText('WIZARD')).toBeInTheDocument()
  })
})
