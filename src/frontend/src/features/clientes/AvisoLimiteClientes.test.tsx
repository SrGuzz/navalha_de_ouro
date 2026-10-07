import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AvisoLimiteClientes } from './AvisoLimiteClientes'

describe('AvisoLimiteClientes', () => {
  it('não aparece sem limite ou longe dele', () => {
    const { container, rerender } = render(<AvisoLimiteClientes uso={{ used: 10, limit: null }} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<AvisoLimiteClientes uso={{ used: 100, limit: 500 }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('avisa quando está perto do limite', () => {
    render(<AvisoLimiteClientes uso={{ used: 460, limit: 500 }} />)
    expect(screen.getByRole('status')).toHaveTextContent('460 de 500 clientes do seu plano.')
    expect(screen.getByRole('status')).toHaveTextContent('Restam 40 vagas.')
  })

  it('no limite explica o bloqueio e a troca de plano', () => {
    render(<AvisoLimiteClientes uso={{ used: 500, limit: 500 }} />)
    expect(screen.getByRole('status')).toHaveTextContent('Limite de 500 clientes do seu plano atingido.')
    expect(screen.getByRole('status')).toHaveTextContent('Troque de plano para cadastrar mais clientes.')
  })
})
