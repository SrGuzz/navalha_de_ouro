import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { addDays, format } from 'date-fns'
import { seedAuthState } from '@/test/auth-fixture'
import { NewAppointmentDialog } from './NewAppointmentDialog'

// Keep the form and domain component real; native inputs expose the options
// without relying on Radix layout APIs that jsdom does not implement.
vi.mock('@/components/ui/select', () => ({
  Select: ({
    children,
    value,
    onValueChange,
    disabled,
  }: {
    children: ReactNode
    value?: string
    onValueChange: (v: string) => void
    disabled?: boolean
  }) => (
    <select value={value ?? ''} onChange={(e) => onValueChange(e.target.value)} disabled={disabled}>
      <option value="">Selecione</option>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
    <option value={value}>{children}</option>
  ),
}))
vi.mock('@/components/ui/combobox', () => ({
  Combobox: ({
    options,
    value,
    onChange,
  }: {
    options: { value: string; label: string }[]
    value?: string
    onChange: (v: string) => void
  }) => (
    <select aria-label="Cliente" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">Cliente</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
vi.mock('@/components/ui/date-picker', () => ({
  DatePicker: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}))
const h = vi.hoisted(() => ({
  barbeiros: [] as {
    id: string
    nome: string
    ativo: boolean
    horario: string
    diasTrabalho: number[]
    inicioMin: number
    fimMin: number
  }[],
  mutate: vi.fn(),
  canUse: false,
}))
vi.mock('@/features/clientes/api', () => ({
  useClientes: () => ({ data: [{ id: 'c1', nome: 'Cliente' }] }),
}))
vi.mock('@/features/catalogo/api', () => ({
  useBarbeiros: () => ({ data: h.barbeiros, isLoading: false }),
  useServicos: () => ({
    data: [
      {
        id: 's1',
        nome: 'Corte',
        tipo: 'servico',
        ativo: true,
        duracaoMin: 30,
        preco: 50,
      },
    ],
  }),
}))
vi.mock('@/features/configuracoes/api', () => ({
  useBarbearia: () => ({
    data: {
      horarios: Array.from({ length: 7 }, () => ({
        aberto: true,
        inicioMin: 540,
        fimMin: 1140,
      })),
    },
  }),
}))
vi.mock('@/features/assinaturas/api', () => ({
  useMembershipBenefit: () => ({
    data: {
      canUse: h.canUse,
      isSubscriber: true,
      planName: 'Plano Corte',
      message: h.canUse ? null : 'Cota deste profissional esgotada.',
    },
    isFetching: false,
    isLoading: false,
  }),
}))
vi.mock('@/features/booking/payment-api', () => ({
  useMetodosPagamento: () => ({ data: { pix: false } }),
  useCreatePixPayment: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('./api', () => ({
  useAgendamentos: () => ({ data: [] }),
  useDisponibilidade: () => ({ data: undefined }),
  useCreateAgendamento: () => ({ mutate: h.mutate, isPending: false }),
}))
const dia = format(addDays(new Date(), 1), 'yyyy-MM-dd')
const barber = (id: string, nome: string) => ({
  id,
  nome,
  ativo: true,
  horario: 'Todos os dias',
  diasTrabalho: [0, 1, 2, 3, 4, 5, 6],
  inicioMin: 540,
  fimMin: 1140,
})
const me = (perfil: 'barbeiro' | 'gerente', barbeiroId?: string) =>
  seedAuthState({
    adminToken: 'staff',
    admin: { id: 1, nome: 'Equipe', email: 'e@test.com', perfil, barbeiroId },
  })
const professional = () => screen.getAllByRole('combobox')[2] as HTMLSelectElement
const view = (open = true) => <NewAppointmentDialog open={open} onOpenChange={vi.fn()} dataInicial={dia} />
beforeEach(() => {
  h.mutate.mockReset()
  h.canUse = false
  h.barbeiros = [barber('b1', 'Bruno'), barber('b2', 'Caio')]
  me('barbeiro', 'b1')
})

describe('Novo agendamento do barbeiro', () => {
  it('não troca um uso de plano por cobrança quando a cota deixa de estar disponível', async () => {
    h.canUse = true
    const user = userEvent.setup()
    const { rerender } = render(view())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cliente' }), 'c1')
    await user.selectOptions(screen.getAllByRole('combobox')[1], 's1')
    await user.selectOptions(screen.getAllByRole('combobox')[3], '10:00')
    expect(screen.getByRole('button', { name: 'Agendar pelo plano' })).toBeEnabled()
    h.canUse = false
    rerender(view())
    expect(screen.getByRole('button', { name: 'Agendar pelo plano' })).toBeDisabled()
    expect(h.mutate).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /Pagar na hora/ }))
    await user.click(screen.getByRole('button', { name: 'Agendar' }))
    await waitFor(() =>
      expect(h.mutate).toHaveBeenCalledWith(expect.objectContaining({ formaPagamento: 'local' }), expect.anything()),
    )
  })
  it('seleciona o próprio profissional e não oferece outro', () => {
    render(view())
    expect(professional()).toHaveValue('b1')
    expect(within(professional()).getByRole('option', { name: 'Bruno' })).toBeInTheDocument()
    expect(within(professional()).queryByRole('option', { name: 'Caio' })).not.toBeInTheDocument()
  })
  it('envia o próprio profissional e preserva o formulário em refetch e reabertura', async () => {
    const user = userEvent.setup()
    const { rerender } = render(view())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cliente' }), 'c1')
    await user.selectOptions(screen.getAllByRole('combobox')[1], 's1')
    await user.selectOptions(screen.getAllByRole('combobox')[3], '10:00')
    h.barbeiros = h.barbeiros.map((b) => ({ ...b }))
    rerender(view())
    expect(screen.getByRole('combobox', { name: 'Cliente' })).toHaveValue('c1')
    expect(screen.getAllByRole('combobox')[3]).toHaveValue('10:00')
    await user.click(screen.getByRole('button', { name: 'Agendar' }))
    await waitFor(() =>
      expect(h.mutate).toHaveBeenCalledWith(
        expect.objectContaining({ barbeiroId: 'b1', clienteId: 'c1' }),
        expect.anything(),
      ),
    )
    rerender(view(false))
    rerender(view(true))
    expect(professional()).toHaveValue('b1')
  })
  it.each([undefined, 'inexistente'])('sem vínculo válido (%s), bloqueia seleção e envio com orientação', (id) => {
    me('barbeiro', id)
    render(view())
    expect(professional()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Agendar' })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent(/profissional ativo/)
    expect(h.mutate).not.toHaveBeenCalled()
  })
  it('revalida o vínculo próprio no envio mesmo se o campo for adulterado', async () => {
    const user = userEvent.setup()
    render(view())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cliente' }), 'c1')
    await user.selectOptions(screen.getAllByRole('combobox')[1], 's1')
    professional().append(new Option('Outra pessoa injetada', 'b2'))
    fireEvent.change(professional(), { target: { value: 'b2' } })
    await user.selectOptions(screen.getAllByRole('combobox')[3], '10:00')
    await user.click(screen.getByRole('button', { name: 'Agendar' }))
    expect(await screen.findByText(/Selecione seu profissional vinculado/)).toBeInTheDocument()
    expect(h.mutate).not.toHaveBeenCalled()
  })
  it('gerente continua podendo selecionar os profissionais da equipe', async () => {
    me('gerente')
    const user = userEvent.setup()
    render(view())
    expect(within(professional()).getByRole('option', { name: 'Bruno' })).toBeInTheDocument()
    expect(within(professional()).getByRole('option', { name: 'Caio' })).toBeInTheDocument()
    await user.selectOptions(professional(), 'b2')
    expect(professional()).toHaveValue('b2')
  })
})
