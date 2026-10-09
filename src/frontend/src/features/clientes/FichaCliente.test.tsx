import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { Cliente } from '@/types/domain'
import { NotasCliente, PreferenciasClienteCard } from './FichaCliente'

const h = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }))

vi.mock('./api', () => ({ useUpdateCliente: () => ({ mutate: h.mutate, isPending: h.isPending }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const CLIENTE: Cliente = {
  id: 'c1', nome: 'Thiago Prado', clienteDesde: '2024-01-01', visitas: 3, faltas: 0, fidelidadeSelos: 2, creditos: 0,
  observacoes: 'Prefere o fim da tarde.', observacoesAtualizadasEm: '2026-10-01T15:00:00-03:00', observacoesAtualizadasPor: 'Rafael',
  preferencias: { maquina: 'Pente 2', barbeiroPreferidoId: 'b1' },
}

describe('Ficha do cliente — notas e preferências', () => {
  afterEach(() => vi.clearAllMocks())

  it('edita e salva as notas internas, mostrando quem editou por último', () => {
    render(<NotasCliente cliente={CLIENTE} />)
    expect(screen.getByText(/só a equipe vê/i)).toBeInTheDocument()
    expect(screen.getByText(/por Rafael/)).toBeInTheDocument()

    const salvar = screen.getByRole('button', { name: 'Salvar notas' })
    expect(salvar).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Notas internas do cliente'), { target: { value: '  Alergia a álcool.  ' } })
    fireEvent.click(salvar)
    expect(h.mutate).toHaveBeenCalledWith({ id: 'c1', patch: { observacoes: 'Alergia a álcool.' } }, expect.anything())
  })

  it('descarta o rascunho e permite apagar as notas', () => {
    render(<NotasCliente cliente={CLIENTE} />)
    const campo = screen.getByLabelText('Notas internas do cliente')

    fireEvent.change(campo, { target: { value: 'outra coisa' } })
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(campo).toHaveValue('Prefere o fim da tarde.')

    fireEvent.change(campo, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar notas' }))
    expect(h.mutate).toHaveBeenCalledWith({ id: 'c1', patch: { observacoes: '' } }, expect.anything())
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
})
