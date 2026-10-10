import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ApiError } from '@/lib/http'
import { ExigeSiteNoAr, GuardaBarbearia } from './GuardaBarbearia'

const h = vi.hoisted(() => ({ erro: null as unknown, barbearia: undefined as unknown }))
vi.mock('@/features/configuracoes/api', () => ({ useBarbearia: () => ({ error: h.erro, data: h.barbearia, isLoading: false }) }))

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

  it('em preparação, entrar/cadastrar voltam para o Início; pronta, abre normalmente', () => {
    const renderLogin = () =>
      render(
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/" element={<div>INICIO</div>} />
            <Route path="/login" element={<ExigeSiteNoAr><div>LOGIN</div></ExigeSiteNoAr>} />
          </Routes>
        </MemoryRouter>,
      )

    h.barbearia = { pronto: false }
    const { unmount } = renderLogin()
    expect(screen.getByText('INICIO')).toBeInTheDocument()
    unmount()

    h.barbearia = { pronto: true }
    renderLogin()
    expect(screen.getByText('LOGIN')).toBeInTheDocument()
    h.barbearia = undefined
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
