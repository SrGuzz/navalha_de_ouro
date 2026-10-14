import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { Cliente } from '@/types/domain'
import type { NotaCliente } from './api'
import { BloqueioCliente, NotasCliente, PreferenciasClienteCard } from './FichaCliente'

const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  bloquear: vi.fn(),
  salvarNota: vi.fn(),
  apagarNota: vi.fn(),
  isPending: false,
  notas: [] as NotaCliente[],
}))

vi.mock('./api', () => ({
  useUpdateCliente: () => ({ mutate: h.mutate, isPending: h.isPending }),
  useBloqueioCliente: () => ({ mutate: h.bloquear, isPending: false }),
  useNotasCliente: () => ({ data: h.notas, isLoading: false, isError: false, refetch: vi.fn() }),
  useSalvarNota: () => ({ mutate: h.salvarNota, isPending: false }),
  useApagarNota: () => ({ mutate: h.apagarNota, isPending: false }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const CLIENTE: Cliente = {
  id: 'c1', nome: 'Thiago Prado', clienteDesde: '2024-01-01', visitas: 3, faltas: 0, fidelidadeSelos: 2, creditos: 0,
  preferencias: { maquina: 'Pente 2', barbeiroPreferidoId: 'b1' },
}

const nota = (over: Partial<NotaCliente>): NotaCliente => ({
  id: 'n1', texto: 'Prefere o fim da tarde.', privada: false, autor: 'Rafael', minha: false, podeApagar: false,
  criadaEm: '2026-10-01T15:00:00-03:00', editadaEm: null, ...over,
})

describe('Ficha do cliente — notas e preferências', () => {
  afterEach(() => vi.clearAllMocks())

  it('lista as notas com autor e adiciona uma nova, da equipe ou só minha', () => {
    h.notas = [nota({}), nota({ id: 'n2', texto: 'Gosta de futebol.', privada: true, minha: true, podeApagar: true, autor: 'Eu' })]
    render(<NotasCliente cliente={CLIENTE} />)

    const lista = screen.getByRole('list', { name: 'Notas do cliente' })
    const daEquipe = within(lista).getByText('Prefere o fim da tarde.').closest('li')!
    expect(within(daEquipe).getByText('Rafael')).toBeInTheDocument()
    // Nota de outra pessoa: sem editar nem apagar.
    expect(within(daEquipe).queryByRole('button', { name: 'Editar' })).toBeNull()
    const minha = within(lista).getByText('Gosta de futebol.').closest('li')!
    expect(within(minha).getByText('Você')).toBeInTheDocument()
    expect(within(minha).getByText(/Só você vê/)).toBeInTheDocument()

    const adicionar = screen.getByRole('button', { name: 'Adicionar nota' })
    expect(adicionar).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Nova nota sobre o cliente'), { target: { value: '  Alergia a álcool.  ' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Só eu vejo a nova nota' }))
    fireEvent.click(adicionar)
    expect(h.salvarNota).toHaveBeenCalledWith({ texto: 'Alergia a álcool.', privada: true }, expect.anything())
  })

  it('o autor edita, troca quem vê e apaga a própria nota', () => {
    h.notas = [nota({ minha: true, podeApagar: true })]
    h.salvarNota.mockImplementation((_dados: unknown, opcoes?: { onSuccess?: () => void }) => opcoes?.onSuccess?.())
    render(<NotasCliente cliente={CLIENTE} />)

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText('Editar nota'), { target: { value: 'Prefere sábado.' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Só eu vejo esta nota' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.salvarNota).toHaveBeenCalledWith({ id: 'n1', texto: 'Prefere sábado.', privada: true }, expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Apagar' }))
    expect(h.apagarNota).toHaveBeenCalledWith('n1', expect.anything())
  })

  it('sem notas, avisa que não há nenhuma', () => {
    h.notas = []
    render(<NotasCliente cliente={CLIENTE} />)
    expect(screen.getByText('Nenhuma nota ainda.')).toBeInTheDocument()
  })

  it('edita as preferências sem perder o barbeiro preferido', () => {
    render(<PreferenciasClienteCard cliente={CLIENTE} />)
    expect(screen.getByText('Pente 2')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText('Estilo'), { target: { value: 'Degradê' } })
    fireEvent.change(screen.getByLabelText('Máquina'), { target: { value: ' ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(h.mutate).toHaveBeenCalledWith(
      { id: 'c1', patch: { preferencias: { estilo: 'Degradê', barbeiroPreferidoId: 'b1' } } },
      expect.anything(),
    )
  })

  it('bloqueia com motivo e desbloqueia', () => {
    const { rerender } = render(<BloqueioCliente cliente={{ ...CLIENTE, faltas: 2 }} />)
    expect(screen.getByText('2 falta(s)')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Bloquear agendamento online' }))
    fireEvent.change(screen.getByLabelText(/motivo/i), { target: { value: 'Faltou sem avisar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar bloqueio' }))
    expect(h.bloquear).toHaveBeenCalledWith({ id: 'c1', bloqueado: true, motivo: 'Faltou sem avisar' }, expect.anything())

    rerender(<BloqueioCliente cliente={{ ...CLIENTE, bloqueado: true, bloqueioMotivo: 'Bloqueio automático: 3 faltas.' }} />)
    expect(screen.getByRole('status')).toHaveTextContent('Bloqueio automático: 3 faltas.')
    fireEvent.click(screen.getByRole('button', { name: 'Desbloquear' }))
    expect(h.bloquear).toHaveBeenCalledWith({ id: 'c1', bloqueado: false, motivo: undefined }, expect.anything())
  })
})
