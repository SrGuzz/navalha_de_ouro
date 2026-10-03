import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { stubBrowserApis } from './test-utils'
import { LandingPage } from './LandingPage'

// Arquivo próprio: a preferência de movimento é lida uma vez pelo framer-motion.
stubBrowserApis({ reducedMotion: true })
vi.mock('@/features/onboarding/api', () => ({ fetchPlans: vi.fn().mockResolvedValue([]) }))

describe('LandingPage com prefers-reduced-motion', () => {
  beforeAll(async () => {
    await import('./sections/BelowFold')
  }, 60_000)

  it('renderiza todo o conteúdo visível, sem estados ocultos de animação', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <LandingPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('heading', { name: /do cadastro ao primeiro agendamento/i }, { timeout: 10_000 })).toBeInTheDocument()

    const ocultos = [...container.querySelectorAll<HTMLElement>('[style]')].filter((el) => el.style.opacity === '0')
    expect(ocultos).toHaveLength(0)

    // O ticker vira uma lista estática única (sem a cópia do loop).
    const pilares = screen.getByRole('region', { name: 'Pilares da plataforma' })
    expect(pilares.querySelectorAll('ul')).toHaveLength(1)
  })
})
