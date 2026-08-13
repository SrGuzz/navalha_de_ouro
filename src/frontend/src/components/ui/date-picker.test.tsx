import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Calendar } from './calendar'
import { DatePicker } from './date-picker'
import { janelaDoDia } from '@/lib/expediente'
import type { Barbearia, Barbeiro } from '@/types/domain'

const FECHADO = { aberto: false, inicioMin: 480, fimMin: 1200 }
const ABERTO = { aberto: true, inicioMin: 480, fimMin: 1200 }

// Dom e seg fechados — igual ao padrão do backend.
const barbearia: Barbearia = {
  id: 'x',
  nome: 'Navalha',
  horarios: [FECHADO, FECHADO, ABERTO, ABERTO, ABERTO, ABERTO, ABERTO],
}

const rafael: Barbeiro = {
  id: 'b1',
  nome: 'Rafael Torres',
  iniciais: 'RT',
  cor: '#C9A227',
  especialidades: 'Degradê',
  notaMedia: 4.9,
  avaliacoes: 10,
  horario: 'Ter–Qui, 9h–19h',
  diasTrabalho: [2, 3, 4],
  inicioMin: 540,
  fimMin: 1140,
  ativo: true,
}

// Julho/2026: dia 5 e 12 são domingos, 6 é segunda, 7 é terça, 10 é sexta.
const JULHO_2026 = new Date(2026, 6, 1)

function diaDoMes(numero: string) {
  const grid = screen.getByRole('grid')
  return within(grid)
    .getAllByRole('button')
    .find((b) => b.textContent?.trim() === numero)
}

function renderCalendario(barbeiro?: Barbeiro) {
  return render(
    <Calendar
      mode="single"
      defaultMonth={JULHO_2026}
      disabled={(data: Date) => !janelaDoDia(data.getDay(), barbearia, barbeiro)}
      onSelect={() => {}}
    />,
  )
}

describe('Calendar com dias bloqueados pelo expediente', () => {
  it('desabilita os dias em que a barbearia está fechada', () => {
    renderCalendario()

    expect(diaDoMes('5')).toBeDisabled() // domingo
    expect(diaDoMes('12')).toBeDisabled() // domingo
    expect(diaDoMes('6')).toBeDisabled() // segunda
  })

  it('mantém clicáveis os dias em que a barbearia abre', () => {
    renderCalendario()

    expect(diaDoMes('7')).toBeEnabled() // terça
    expect(diaDoMes('10')).toBeEnabled() // sexta
  })

  // Os estados vêm como data-* na célula; o estilo depende disso.
  it('marca a célula do dia bloqueado com data-disabled', () => {
    renderCalendario()
    expect(diaDoMes('5')!.closest('td')).toHaveAttribute('data-disabled')
    expect(diaDoMes('7')!.closest('td')).not.toHaveAttribute('data-disabled')
  })

  it('marca a célula do dia selecionado com data-selected', () => {
    render(
      <Calendar
        mode="single"
        defaultMonth={JULHO_2026}
        selected={new Date(2026, 6, 7)}
        disabled={(data: Date) => !janelaDoDia(data.getDay(), barbearia)}
        onSelect={() => {}}
      />,
    )
    expect(diaDoMes('7')!.closest('td')).toHaveAttribute('data-selected')
  })

  it('também bloqueia os dias fora da escala do barbeiro escolhido', () => {
    renderCalendario(rafael) // atende Ter–Qui

    expect(diaDoMes('7')).toBeEnabled() // terça
    expect(diaDoMes('8')).toBeEnabled() // quarta
    expect(diaDoMes('10')).toBeDisabled() // sexta — folga do Rafael
    expect(diaDoMes('11')).toBeDisabled() // sábado — folga do Rafael
  })

  it('não dispara seleção ao clicar num dia bloqueado', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(
      <Calendar
        mode="single"
        defaultMonth={JULHO_2026}
        disabled={(data: Date) => !janelaDoDia(data.getDay(), barbearia)}
        onSelect={onSelect}
      />,
    )

    await user.click(diaDoMes('5')!) // domingo
    expect(onSelect).not.toHaveBeenCalled()

    await user.click(diaDoMes('7')!) // terça
    expect(onSelect).toHaveBeenCalled()
  })
})

describe('DatePicker', () => {
  it('mostra a data escolhida por extenso no gatilho', () => {
    render(<DatePicker value="2026-07-07" onChange={() => {}} />)
    // parseISO local: não pode escorregar para 06/07 por fuso.
    expect(screen.getByRole('button')).toHaveTextContent('7 de jul')
  })

  it('abre o calendário e devolve a data em ISO', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <DatePicker
        value="2026-07-07"
        onChange={onChange}
        disabled={(data: Date) => !janelaDoDia(data.getDay(), barbearia)}
        legenda="Riscados: a barbearia não abre."
      />,
    )

    await user.click(screen.getByRole('button'))

    expect(await screen.findByRole('grid')).toBeInTheDocument()
    expect(screen.getByText('Riscados: a barbearia não abre.')).toBeInTheDocument()
    expect(diaDoMes('12')).toBeDisabled() // domingo

    await user.click(diaDoMes('9')!) // quinta
    expect(onChange).toHaveBeenCalledWith('2026-07-09')
  })
})
