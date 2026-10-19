import { seedAuthState } from '@/test/auth-fixture'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { format, addDays } from 'date-fns'
import { useMembershipBenefit } from '@/features/assinaturas/api'
import { NewAppointmentDialog } from '@/features/agenda/NewAppointmentDialog'
import { useAuthStore } from '@/store/auth-store'
import { useBookingStore } from './store'
import { BookingWizardPage } from './BookingWizardPage'

// Só as primitivas de entrada do painel são nativas neste teste; formulário,
// componentes de domínio, hooks, query keys e requisições HTTP são os reais.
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

const dia = format(addDays(new Date(), 1), 'yyyy-MM-dd')
const cliente = {
  id: 'c1',
  nome: 'Cliente',
  telefone: '11999999999',
  cpf: '11144477735',
  clienteDesde: '2026-01-01',
  visitas: 0,
  faltas: 0,
  fidelidadeSelos: 0,
  creditos: 0,
}
const servico = {
  id: 's1',
  nome: 'Corte',
  duracaoMin: 30,
  preco: 50,
  comissaoPct: 0,
  tipo: 'servico',
  ativo: true,
  cobrePorAssinatura: false,
}
const barbeiro = {
  id: 'b1',
  nome: 'Bruno',
  iniciais: 'BR',
  cor: '#000',
  especialidades: 'Corte',
  notaMedia: 5,
  avaliacoes: 1,
  horario: '',
  diasTrabalho: [0, 1, 2, 3, 4, 5, 6],
  inicioMin: 540,
  fimMin: 1200,
  ativo: true,
}
let consultas: URL[]
let getBeneficio: (url: URL) => Response | Promise<Response>

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
  })
}

function beneficio(canUse: boolean) {
  return {
    isSubscriber: true,
    subscriptionId: null,
    subscriptionStatus: 'cancelado',
    planId: null,
    planName: 'Clube Rede',
    serviceCovered: true,
    canUse,
    unlimited: false,
    limit: 4,
    used: 2,
    remaining: 2,
    cycleStartsAt: dia,
    cycleEndsAt: dia,
    origem: 'rede',
    redeOrigemNome: 'Origem em outro fuso',
    message: canUse ? 'Serviço incluído.' : 'Este horário fica depois do último dia pago na origem.',
  }
}

function montar(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Fase7: benefício por data e hora local, inclusive no último dia pago', () => {
  beforeEach(async () => {
    seedAuthState({ clienteToken: 'token', cliente })
    useBookingStore.getState().reset()
    consultas = []
    // Respostas do servidor para filial UTC−3 e origem UTC+3: às 18h da
    // filial já é o dia seguinte na origem. O front não converte nem infere.
    getBeneficio = (url) =>
      json(beneficio(!url.searchParams.has('inicioMin') || Number(url.searchParams.get('inicioMin')) < 1080))
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(String(input), 'http://localhost')
        if (url.pathname === '/api/assinatura/beneficio') {
          consultas.push(url)
          return getBeneficio(url)
        }
        if (url.pathname === '/api/servicos') return json([servico])
        if (url.pathname === '/api/barbeiros') return json([barbeiro])
        if (url.pathname === '/api/clientes') return json([cliente])
        if (url.pathname === '/api/barbearia')
          return json({
            nome: 'Filial',
            horarios: Array.from({ length: 7 }, () => ({
              aberto: true,
              inicioMin: 540,
              fimMin: 1200,
            })),
            regras: { slotMinutes: 30 },
          })
        if (url.pathname === '/api/pagamentos/metodos') return json({ pix: false, cartao: false, local: true })
        if (url.pathname === '/api/agendamentos/disponibilidade')
          return json({
            slots: [
              { inicioMin: 1050, hora: '17:30' },
              { inicioMin: 1080, hora: '18:00' },
            ],
          })
        return json([])
      }),
    )
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    await useAuthStore.getState().clearCliente()
    useBookingStore.getState().reset()
  })

  it('hook inclui inicioMin na key e na query, distingue 0 e 1439 da prévia sem hora', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { result, rerender, unmount } = renderHook(
      ({ min }: { min?: number }) => useMembershipBenefit('s1', dia, 'c1', min),
      {
        initialProps: { min: undefined as number | undefined },
        wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
      },
    )
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(consultas[0].searchParams.has('inicioMin')).toBe(false)
    for (const min of [0, 1439]) {
      rerender({ min })
      await waitFor(() => expect(result.current.isSuccess).toBe(true))
      expect(consultas.at(-1)?.searchParams.get('inicioMin')).toBe(String(min))
      expect(consultas.at(-1)?.searchParams.get('clienteId')).toBe('c1')
      expect(
        qc.getQueryData(['membership-benefit', 's1', dia, 'c1', min, undefined, undefined, undefined]),
      ).toBeDefined()
    }
    expect(consultas).toHaveLength(3)
    unmount()
    await waitFor(() => expect(qc.getQueryCache().getAll()).toHaveLength(0))
  })

  it('separa cache por profissional e envia o agendamento próprio na prévia de reagendamento', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { result, rerender } = renderHook(
      ({ barber }: { barber: string }) => useMembershipBenefit('s1', dia, 'c1', 1050, barber, 30, 'a-proprio'),
      {
        initialProps: { barber: 'b1' },
        wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
      },
    )
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(consultas.at(-1)?.searchParams.get('barbeiroId')).toBe('b1')
    expect(consultas.at(-1)?.searchParams.get('agendamentoId')).toBe('a-proprio')
    expect(consultas.at(-1)?.searchParams.get('duracaoMin')).toBe('30')
    rerender({ barber: 'b2' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(consultas.at(-1)?.searchParams.get('barbeiroId')).toBe('b2')
    expect(qc.getQueryData(['membership-benefit', 's1', dia, 'c1', 1050, 'b2', 30, 'a-proprio'])).toBeDefined()
  })

  it('Wizard reconsulta a cada escolha de hora e retira cobertura quando o servidor cruza o ciclo da origem', async () => {
    useBookingStore.setState({
      step: 3,
      servicoId: 's1',
      barbeiroId: 'b1',
      dia,
    })
    const user = userEvent.setup()
    montar(<BookingWizardPage />)
    await waitFor(() => expect(screen.getByRole('button', { name: '17:30' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: '17:30' }))
    await waitFor(() => expect(consultas.at(-1)?.searchParams.get('inicioMin')).toBe('1050'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByText('Incluído no Clube Rede — sem custo adicional')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button')[0])
    await user.click(screen.getByRole('button', { name: '18:00' }))
    await waitFor(() => expect(consultas.at(-1)?.searchParams.get('inicioMin')).toBe('1080'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(await screen.findByText('Este horário fica depois do último dia pago na origem.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmar agendamento' })).not.toBeInTheDocument()
    expect(consultas.at(-1)?.searchParams.get('data')).toBe(dia)
  })

  it('NewAppointmentDialog reconsulta hora/cliente locais e deixa de oferecer plano depois da fronteira do ciclo', async () => {
    const user = userEvent.setup()
    montar(<NewAppointmentDialog open onOpenChange={vi.fn()} dataInicial={dia} />)
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'Cliente' })).toHaveLength(2))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cliente' }), 'c1')
    await user.selectOptions(screen.getAllByRole('combobox')[1], 's1')
    await user.selectOptions(screen.getAllByRole('combobox')[2], 'b1')
    await user.selectOptions(screen.getAllByRole('combobox')[3], '17:30')
    await waitFor(() => expect(consultas.at(-1)?.searchParams.get('inicioMin')).toBe('1050'))
    expect(await screen.findByRole('button', { name: 'Agendar pelo plano' })).toBeInTheDocument()
    await user.selectOptions(screen.getAllByRole('combobox')[3], '18:00')
    await waitFor(() => expect(consultas.at(-1)?.searchParams.get('inicioMin')).toBe('1080'))
    expect(await screen.findByText('Este horário fica depois do último dia pago na origem.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Agendar pelo plano' })).toBeDisabled()
    expect(consultas.at(-1)?.searchParams.get('clienteId')).toBe('c1')
    expect(consultas.at(-1)?.searchParams.get('data')).toBe(dia)
  })
})
