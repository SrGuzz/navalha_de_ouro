import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StatusPill } from './StatusPill'

describe('StatusPill', () => {
  it('renders the Portuguese label for each status', () => {
    render(<StatusPill status="concluido" />)
    expect(screen.getByText('Concluído')).toBeInTheDocument()
  })

  it('renders no-show with its own label', () => {
    render(<StatusPill status="noshow" />)
    expect(screen.getByText('No-show')).toBeInTheDocument()
  })
})
