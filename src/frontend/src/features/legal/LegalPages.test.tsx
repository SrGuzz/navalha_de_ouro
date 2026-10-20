import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PrivacyPolicyPage } from './LegalPages'

describe('páginas legais', () => {
  it('aplica os tokens secundários medidos à descrição e à data do documento', () => {
    render(<PrivacyPolicyPage />)

    expect(screen.getByText(/Esta política explica/)).toHaveClass('text-muted-foreground')
    expect(screen.getByText(/Versão 2026-08/)).toHaveClass('text-muted-2')
  })
})
