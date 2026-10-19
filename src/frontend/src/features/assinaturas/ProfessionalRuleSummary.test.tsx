import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { PlanoCard } from '@/features/booking/PlanoCard'

afterEach(() => vi.unstubAllGlobals())
describe('Resumo público de regras do plano', () => {
  it('informa total por ciclo, profissional com teto e limite de uso na rede', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify([{ id: 'j', nome: 'João', ativo: true }]), {
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    )
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PlanoCard
            plano={{
              id: 'p',
              nome: 'Ouro',
              precoMensal: 100,
              ciclo: 'mensal',
              assinantesAtivos: 0,
              servicosIncluidos: [
                {
                  servicoId: 's',
                  servicoNome: 'Corte',
                  quantidade: 4,
                  professionalRule: {
                    mode: 'flexible',
                    barberIds: [],
                    groups: [{ id: 'g1', barberIds: ['j'], limit: 2 }],
                  },
                },
              ],
            }}
            atual={false}
            popular={false}
            temAssinaturaAtual={false}
            verificandoAssinatura={false}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText(/João: até 2/)).toBeInTheDocument()
    expect(screen.getByText('por ciclo')).toBeInTheDocument()
    expect(screen.getByText(/não podem ser usados em outras unidades/)).toBeInTheDocument()
  })
})
