import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LandingPage } from './LandingPage'

function renderLanding() {
  return render(
    <MemoryRouter>
      <LandingPage />
    </MemoryRouter>,
  )
}

describe('LandingPage (domínio raiz)', () => {
  it('mostra a marca da plataforma e a headline', () => {
    renderLanding()
    // Marca (aparece no nav e no rodapé).
    expect(screen.getAllByText('NAVALHA DE OURO').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: /o mês previsível/i })).toBeInTheDocument()
  })

  it('as CTAs "Testar 14 dias grátis" levam ao onboarding', () => {
    renderLanding()
    const ctas = screen.getAllByRole('link', { name: /Testar 14 dias grátis/i })
    expect(ctas.length).toBeGreaterThan(0)
    for (const cta of ctas) {
      expect(cta).toHaveAttribute('href', '/cadastrar-barbearia')
    }
  })

  it('o rodapé linka termos e privacidade existentes', () => {
    renderLanding()
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByRole('link', { name: 'Termos' })).toHaveAttribute('href', '/termos-de-uso')
    expect(within(footer).getByRole('link', { name: 'Privacidade' })).toHaveAttribute('href', '/politica-de-privacidade')
  })
})
