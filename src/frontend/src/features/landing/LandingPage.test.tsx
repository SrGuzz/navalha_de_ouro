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
  it('apresenta a AW Code, sem confundir a empresa com um produto', () => {
    renderLanding()
    expect(screen.getAllByText('AW CODE').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: /software que tira operações do improviso/i })).toBeInTheDocument()
    expect(screen.getByText('Navalha de Ouro')).toBeInTheDocument()
  })

  it('mantém acesso separado para a plataforma', () => {
    renderLanding()
    expect(screen.getByRole('link', { name: 'Acessar plataforma' })).toHaveAttribute('href', '/platform/login')
  })

  it('o rodapé linka termos e privacidade existentes', () => {
    renderLanding()
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByRole('link', { name: 'Termos' })).toHaveAttribute('href', '/termos-de-uso')
    expect(within(footer).getByRole('link', { name: 'Privacidade' })).toHaveAttribute('href', '/politica-de-privacidade')
  })
})
