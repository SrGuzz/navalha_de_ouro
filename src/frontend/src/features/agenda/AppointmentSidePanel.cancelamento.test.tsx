import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { addDays, addHours, format } from 'date-fns'
import type { Agendamento, RegrasBarbearia } from '@/types/domain'
import { AppointmentSidePanel } from './AppointmentSidePanel'

const h = vi.hoisted(() => ({
  regras: {
    allowNoPreference: false,
    allowReschedule: true,
    allowCancellation: true,
    cancellationLimitHours: 12,
    cancelamentoTardio: 'bloquear',
    whatsappAtivo: false,
  } as RegrasBarbearia,
  success: vi.fn(),
  mutate: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: h.success } }))
vi.mock('@/features/clientes/api', () => ({
  useCliente: () => ({ data: { nome: 'Cliente', faltas: 0, visitas: 0 } }),
}))
vi.mock('@/features/catalogo/api', () => ({
  useBarbeiros: () => ({ data: [{ id: 'b', nome: 'Barbeiro' }] }),
  useServicos: () => ({ data: [{ id: 's', nome: 'Corte', preco: 83 }] }),
}))
vi.mock('@/features/configuracoes/api', () => ({
  useBarbearia: () => ({ data: { regras: h.regras } }),
}))
vi.mock('./api', () => ({
  useUpdateAgendamento: () => ({ mutate: h.mutate }),
  useAppointmentRescheduleHistory: () => ({ data: [] }),
}))

function appointment(extra: Partial<Agendamento> = {}): Agendamento {
  return {
    id: 'a',
    clienteId: 'c',
    clienteNome: 'Cliente',
    servicoId: 's',
    servicoNome: 'Corte',
    barbeiroId: 'b',
    data: format(addDays(new Date(), 3), 'yyyy-MM-dd'),
    inicioMin: 600,
    duracaoMin: 30,
    status: 'agendado',
    pago: true,
    assinante: false,
    formaPagamento: 'pix',
    ...extra,
  }
}
beforeEach(() => {
  h.regras = {
    ...h.regras,
    cancellationLimitHours: 12,
    cancelamentoTardio: 'bloquear',
  }
  h.success.mockReset()
  h.mutate.mockReset().mockImplementation((_values, options) => options.onSuccess())
})
async function openCancellation(agendamento: Agendamento) {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <AppointmentSidePanel agendamento={agendamento} onClose={vi.fn()} />
    </MemoryRouter>,
  )
  await user.click(screen.getByRole('button', { name: 'Cancelar' }))
  const dialog = await screen.findByRole('dialog', {
    name: 'Cancelar este agendamento?',
  })
  return { user, dialog }
}
describe('Cancelamento no painel com política real', () => {
  it('PIX pago solicita estorno e aguarda confirmação, sem crédito ou prazo de demonstração', async () => {
    const { user, dialog } = await openCancellation(appointment())
    expect(within(dialog).getByText(/estorno será solicitado/)).toBeInTheDocument()
    expect(within(dialog).getByText(/conclusão depende da confirmação do provedor/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/\+2h|crédito integral/)).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar agendamento' }))
    expect(h.success).toHaveBeenCalledWith(
      expect.stringMatching(/estorno foi solicitado.*conclusão depende da confirmação do provedor/),
    )
    expect(h.success).not.toHaveBeenCalledWith(expect.stringMatching(/R\$|devolvido|estornado|crédito/))
  })
  it('pagamento no balcão mantém o crédito real da política sem inventar R$55', async () => {
    const { user, dialog } = await openCancellation(appointment({ formaPagamento: 'dinheiro' }))
    expect(within(dialog).getByText(/volta como crédito/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar agendamento' }))
    expect(h.success).toHaveBeenCalledWith('Agendamento cancelado. O valor voltou como crédito na sua conta.')
  })
  it.each([
    ['requested', 'Estorno solicitado'],
    ['pending', 'Aguardando confirmação do estorno'],
    ['completed', 'Estorno concluído'],
    ['failed', 'Estorno falhou'],
  ] as const)('toast da equipe usa %s retornado pelo servidor', async (refundStatus, label) => {
    h.mutate.mockImplementation((_values, options) => options.onSuccess({ refundStatus }))
    const { user, dialog } = await openCancellation(appointment())
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar agendamento' }))
    expect(h.success).toHaveBeenCalledWith(expect.stringContaining(label))
  })
  it('retenção segue o prazo configurado, não um prazo fixo de duas horas', async () => {
    h.regras = {
      ...h.regras,
      cancellationLimitHours: 6,
      cancelamentoTardio: 'reter_sinal',
    }
    const soon = addHours(new Date(), 1)
    const { user, dialog } = await openCancellation(
      appointment({
        data: format(soon, 'yyyy-MM-dd'),
        inicioMin: soon.getHours() * 60 + soon.getMinutes(),
      }),
    )
    expect(within(dialog).getByText(/Faltam menos de 6h.*valor pago não é devolvido/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar agendamento' }))
    expect(h.success).toHaveBeenCalledWith(expect.stringMatching(/valor pago fica com a barbearia/))
  })
  it('sem pagamento, apenas confirma cancelamento sem lançar crédito fictício', async () => {
    const { user, dialog } = await openCancellation(appointment({ pago: false, formaPagamento: 'local' }))
    expect(within(dialog).getByText(/Nada foi cobrado/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar agendamento' }))
    expect(h.success).toHaveBeenCalledWith('Agendamento cancelado.')
  })
})
