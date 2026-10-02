import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MultiSelect } from './multi-select'

const OPCOES = [
  { value: 'agenda', label: 'Agenda' },
  { value: 'advanced_reports', label: 'Relatórios avançados' },
  { value: 'api_access', label: 'Acesso à API' },
]

function Harness({ inicial = [] as string[], onChange = vi.fn() }) {
  const [v, setV] = useState(inicial)
  return <MultiSelect options={OPCOES} value={v} onChange={(x) => { setV(x); onChange(x) }} placeholder="Selecione os recursos" />
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView']
})

describe('MultiSelect', () => {
  it('marca vários itens sem fechar a lista e mantém a ordem das opções', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)

    expect(screen.getByText('Selecione os recursos')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox'))
    await user.click(screen.getByRole('option', { name: 'Acesso à API' }))
    await user.click(screen.getByRole('option', { name: 'Agenda' }))

    expect(onChange).toHaveBeenLastCalledWith(['agenda', 'api_access'])
    expect(screen.getByRole('option', { name: 'Agenda' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('option', { name: 'Relatórios avançados' })).toHaveAttribute('aria-selected', 'false')
  })

  it('remove pelo chip e desmarca na lista', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness inicial={['agenda', 'advanced_reports']} onChange={onChange} />)

    const trigger = screen.getByRole('combobox')
    expect(within(trigger).getByText('Agenda')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remover Agenda' }))

    expect(onChange).toHaveBeenLastCalledWith(['advanced_reports'])
    expect(within(trigger).queryByText('Agenda')).not.toBeInTheDocument()
  })

  it('busca sem acento e alterna com Enter', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)

    await user.click(screen.getByRole('combobox'))
    await user.keyboard('relatorios')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await user.keyboard('{Enter}')

    expect(onChange).toHaveBeenLastCalledWith(['advanced_reports'])
  })
})
