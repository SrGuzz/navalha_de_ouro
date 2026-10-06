import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/lib/http'
import { GuardaBarbearia } from './GuardaBarbearia'

const h = vi.hoisted(() => ({ erro: null as unknown }))
vi.mock('@/features/configuracoes/api', () => ({ useBarbearia: () => ({ error: h.erro }) }))

function renderGuarda() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <GuardaBarbearia>
        <div>VITRINE</div>
      </GuardaBarbearia>
    </QueryClientProvider>,
  )
}

describe('GuardaBarbearia', () => {
  it('barbearia suspensa (403) mostra o aviso no lugar da vitrine', () => {
    h.erro = new ApiError(403, 'Esta barbearia está indisponível no momento.')
    renderGuarda()
    expect(screen.getByRole('heading', { name: 'Barbearia indisponível' })).toBeInTheDocument()
    expect(screen.queryByText('VITRINE')).not.toBeInTheDocument()
  })

  it('outros erros e a barbearia ativa seguem para a vitrine', () => {
    h.erro = new ApiError(500, 'x')
    const { unmount } = renderGuarda()
    expect(screen.getByText('VITRINE')).toBeInTheDocument()
    unmount()

    h.erro = null
    renderGuarda()
    expect(screen.getByText('VITRINE')).toBeInTheDocument()
  })
})
