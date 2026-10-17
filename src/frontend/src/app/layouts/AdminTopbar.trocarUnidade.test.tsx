import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { UnidadesDaRede } from '@/features/rede/api'
import { useSessionStore } from '@/store/session-store'
import { AdminTopbar } from './AdminTopbar'

const h = vi.hoisted(() => ({ rede: { rede: null, unidades: [] } as UnidadesDaRede }))
vi.mock('@/features/auth/api', () => ({ logoutAdmin: vi.fn(), salvarModoDoPainel: vi.fn() }))
vi.mock('@/features/notificacoes/api', () => ({ useNotificacoes: () => ({ data: [] }) }))
vi.mock('@/features/rede/api', () => ({ useUnidadesDaRede: () => ({ data: h.rede }) }))

// jsdom não implementa estes; o Radix DropdownMenu usa ao abrir.
beforeEach(() => {
  Element.prototype.hasPointerCapture = vi.fn() as unknown as Element['hasPointerCapture']
  Element.prototype.releasePointerCapture = vi.fn() as unknown as Element['releasePointerCapture']
  Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView']
})

const assign = vi.fn()

async function abrirMenu() {
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AdminTopbar />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await user.click(screen.getByRole('button', { name: /Camila Duarte/ }))
  await screen.findByText('Sair da conta')
  return user
}

const unidade = (id: string, nome: string, extra: { atual?: boolean; matriz?: boolean } = {}) => ({
  id,
  nome,
  atual: false,
  matriz: false,
  url: `https://${id}.exemplo.com/admin`,
  ...extra,
})

describe('AdminTopbar — trocar de unidade', () => {
  beforeEach(() => {
    seedAuthState({ adminToken: 't', admin: { id: 1, nome: 'Camila Duarte', email: 'c@x.com', perfil: 'gerente' } })
    useSessionStore.setState({ perfil: 'gerente' })
    vi.stubGlobal('location', { ...window.location, assign })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('barbearia sem rede não mostra a troca', async () => {
    h.rede = { rede: null, unidades: [] }
    await abrirMenu()

    expect(screen.queryByText('Trocar de unidade')).toBeNull()
  })

  it('rede com uma só unidade não mostra a troca', async () => {
    h.rede = { rede: { id: '1', nome: 'Rede Navalha' }, unidades: [unidade('centro', 'Navalha Centro', { atual: true, matriz: true })] }
    await abrirMenu()

    expect(screen.queryByText('Trocar de unidade')).toBeNull()
  })

  it('lista as unidades, marca a atual e a matriz e abre o endereço da outra', async () => {
    h.rede = {
      rede: { id: '1', nome: 'Rede Navalha' },
      unidades: [
        unidade('centro', 'Navalha Centro', { matriz: true }),
        unidade('sul', 'Navalha Sul', { atual: true }),
      ],
    }
    const user = await abrirMenu()

    expect(screen.getByText('Trocar de unidade')).toBeInTheDocument()
    expect(screen.getByText(/A troca contínua exige contas vinculadas/)).toBeInTheDocument()
    expect(screen.getByText('Você está aqui')).toBeInTheDocument()
    expect(screen.getByText('Matriz')).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /Navalha Sul/ })).toHaveAttribute('aria-disabled', 'true')

    await user.click(screen.getByRole('menuitem', { name: /Navalha Centro/ }))

    expect(assign).toHaveBeenCalledWith('https://centro.exemplo.com/admin')
  })
})
