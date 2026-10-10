import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AparenciaTab } from './AparenciaTab'

const h = vi.hoisted(() => ({
  aparencia: { tema: 'escuro', corDestaque: null, permitido: true } as { tema: string; corDestaque: string | null; permitido: boolean },
  salvar: vi.fn(),
}))

vi.mock('./api', () => ({
  useAparencia: () => ({ data: h.aparencia, isLoading: false, isError: false }),
  useBarbearia: () => ({ data: { nome: 'AW CODE' } }),
  useUpdateAparencia: () => ({ mutate: h.salvar, isPending: false }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function abrir() {
  return render(
    <MemoryRouter>
      <AparenciaTab />
    </MemoryRouter>,
  )
}

describe('AparenciaTab — tema e cor do site (Pro)', () => {
  afterEach(() => {
    h.aparencia = { tema: 'escuro', corDestaque: null, permitido: true }
    vi.clearAllMocks()
  })

  it('escolhe tema claro e uma cor sugerida, mostra a prévia e salva', () => {
    abrir()
    expect(screen.getByRole('button', { name: 'Salvar aparência' })).toBeDisabled()

    fireEvent.click(screen.getByRole('radio', { name: /Claro/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Azul' }))
    expect(screen.getByText('Tema claro')).toBeInTheDocument()
    expect(screen.getByText('AW CODE')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Salvar aparência' }))
    expect(h.salvar).toHaveBeenCalledWith({ tema: 'claro', corDestaque: '#2f6fe0' }, expect.anything())
  })

  it('automático mostra a prévia nos dois temas', () => {
    abrir()
    fireEvent.click(screen.getByRole('radio', { name: /Automático/ }))
    expect(screen.getByText('Tema escuro')).toBeInTheDocument()
    expect(screen.getByText('Tema claro')).toBeInTheDocument()
  })

  it('cor livre muito clara no tema claro avisa que o tom foi ajustado; dourado salva como padrão', () => {
    h.aparencia = { tema: 'claro', corDestaque: '#2f6fe0', permitido: true }
    abrir()

    fireEvent.change(screen.getByLabelText('Código da cor'), { target: { value: '#ffff00' } })
    expect(screen.getByText(/Ajustamos o tom da cor/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Dourado' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar aparência' }))
    expect(h.salvar).toHaveBeenCalledWith({ tema: 'claro', corDestaque: null }, expect.anything())
  })

  it('sem o recurso no plano: explica, trava as opções e leva aos planos', () => {
    h.aparencia = { tema: 'escuro', corDestaque: null, permitido: false }
    abrir()

    expect(screen.getByRole('status')).toHaveTextContent('Disponível no plano Pro')
    expect(screen.getByRole('radio', { name: /Claro/ })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Ver planos' })).toHaveAttribute('href', '/admin/faturas')
    expect(screen.queryByRole('button', { name: 'Salvar aparência' })).not.toBeInTheDocument()
  })
})
