import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useAuthStore } from '@/store/auth-store'
import type { Usuario } from '@/types/domain'
import { UsuariosTab } from './UsuariosTab'

const USUARIOS: Usuario[] = [
  { id: '1', nome: 'Ricardo Amaral', email: 'ricardo@exemplo.com', perfil: 'dono' },
  { id: '2', nome: 'Paula Siqueira', email: 'paula@exemplo.com', perfil: 'gerente' },
  { id: '4', nome: 'Rafael Torres', email: 'rafael@exemplo.com', perfil: 'barbeiro', barbeiroId: 'b1' },
]

vi.mock('./api', () => ({
  useUsuarios: () => ({ data: USUARIOS, isLoading: false }),
  useCreateUsuario: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateUsuario: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/features/catalogo/api', () => ({ useBarbeiros: () => ({ data: [] }) }))

describe('UsuariosTab', () => {
  beforeEach(() => {
    useAuthStore.setState({ admin: { id: 1, nome: 'Ricardo Amaral', email: 'ricardo@exemplo.com', perfil: 'dono' } })
  })
  afterEach(() => useAuthStore.setState({ admin: null }))

  const tabela = () => screen.getByRole('table')

  it('lista quem tem acesso, marca o usuário atual e conta por perfil', () => {
    render(<UsuariosTab />)

    const ricardo = within(tabela()).getByText('Ricardo Amaral').closest('tr') as HTMLElement
    expect(within(ricardo).getByText('Você')).toBeInTheDocument()
    expect(within(tabela()).getAllByText('Você')).toHaveLength(1)
    expect(screen.getByText('usuários com acesso')).toBeInTheDocument()
  })

  it('busca por nome ou e-mail', async () => {
    const user = userEvent.setup()
    render(<UsuariosTab />)

    await user.type(screen.getByRole('searchbox', { name: 'Buscar usuário' }), 'paula@')
    expect(within(tabela()).getByText('Paula Siqueira')).toBeInTheDocument()
    expect(within(tabela()).queryByText('Rafael Torres')).not.toBeInTheDocument()

    await user.clear(screen.getByRole('searchbox', { name: 'Buscar usuário' }))
    await user.type(screen.getByRole('searchbox', { name: 'Buscar usuário' }), 'ninguém')
    expect(screen.getByText('Nenhum usuário encontrado com essa busca.')).toBeInTheDocument()
  })

  it('mostra as áreas que cada perfil acessa', async () => {
    const user = userEvent.setup()
    render(<UsuariosTab />)

    const perfis = screen.getByRole('group', { name: 'Perfil' })
    await user.click(within(perfis).getByRole('button', { name: 'Recepcionista' }))
    const acessos = screen.getByRole('list', { name: 'Acessos do perfil Recepcionista' })
    expect(within(acessos).getByText('Agenda').parentElement).toHaveTextContent('(acessa)')
    expect(within(acessos).getByText('Configurações').parentElement).toHaveTextContent('(sem acesso)')
  })

  it('abre o cadastro e a edição', async () => {
    const user = userEvent.setup()
    render(<UsuariosTab />)

    await user.click(screen.getByRole('button', { name: 'Novo usuário' }))
    expect(await screen.findByRole('dialog', { name: 'Novo usuário' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    await user.click(screen.getByRole('button', { name: 'Editar Paula Siqueira' }))
    expect(await screen.findByLabelText('Nome completo')).toHaveValue('Paula Siqueira')
  })
})
