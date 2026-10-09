import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ImportarClientesDialog } from './ImportarClientesDialog'

const h = vi.hoisted(() => ({ post: vi.fn() }))

vi.mock('@/lib/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/http')>()),
  apiPost: (...args: unknown[]) => h.post(...args),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function renderDialog() {
  const qc = new QueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <ImportarClientesDialog open onOpenChange={() => {}} />
    </QueryClientProvider>,
  )
}

function arquivo(conteudo: string) {
  return new File([conteudo], 'clientes.csv', { type: 'text/csv' })
}

describe('ImportarClientesDialog', () => {
  afterEach(() => vi.clearAllMocks())

  it('confere a planilha (simulação) e só importa ao confirmar', async () => {
    h.post
      .mockResolvedValueOnce({ criados: 1, ignorados: [{ linha: 3, nome: 'Bia', motivo: 'Telefone já cadastrado.' }] })
      .mockResolvedValueOnce({ criados: 1, ignorados: [{ linha: 3, nome: 'Bia', motivo: 'Telefone já cadastrado.' }] })
    renderDialog()

    fireEvent.change(screen.getByLabelText('Arquivo da planilha'), {
      target: { files: [arquivo('Nome;Telefone\nAna;(11) 91111-1111\nBia;(11) 92222-2222\n')] },
    })

    await screen.findByText('1 cliente(s) serão importados.')
    expect(h.post).toHaveBeenCalledWith('/api/clientes/importar', {
      simular: true,
      linhas: [
        { linha: 2, nome: 'Ana', telefone: '(11) 91111-1111' },
        { linha: 3, nome: 'Bia', telefone: '(11) 92222-2222' },
      ],
    })
    expect(screen.getByText(/Linha 3 \(Bia\): Telefone já cadastrado/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 cliente(s)' }))
    await screen.findByText('1 cliente(s) importado(s).')
    expect(h.post).toHaveBeenLastCalledWith('/api/clientes/importar', expect.objectContaining({ simular: false }))
    expect(screen.getByRole('button', { name: 'Concluir' })).toBeInTheDocument()
  })

  it('sem colunas de nome e telefone, não envia nada', async () => {
    renderDialog()
    fireEvent.change(screen.getByLabelText('Arquivo da planilha'), { target: { files: [arquivo('Coluna A;Coluna B\nx;y\n')] } })

    await waitFor(() => expect(screen.getByText('clientes.csv')).toBeInTheDocument())
    expect(h.post).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Importar' })).toBeDisabled()
  })
})
