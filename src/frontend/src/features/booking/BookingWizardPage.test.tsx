import { seedAuthState } from '@/test/auth-fixture'
import { format } from 'date-fns'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Agendamento, Cliente, MembershipBenefit } from '@/types/domain'
import { ApiError } from '@/lib/http'
import { useBookingStore } from './store'
import { BookingWizardPage } from './BookingWizardPage'

// Fixtures em vi.hoisted (as factories do vi.mock são içadas acima dos imports).
const fx = vi.hoisted(() => ({
  barbearia: {
    id: 'x',
    nome: 'Teste',
    horarios: Array.from({ length: 7 }, () => ({
      aberto: true,
      inicioMin: 540,
      fimMin: 1140,
    })),
    regras: {
      allowNoPreference: true,
      allowReschedule: true,
      allowCancellation: true,
      cancellationLimitHours: 2,
      cancelamentoTardio: 'bloquear',
      whatsappAtivo: false,
    },
  },
  barbeiro: {
    id: 'b1',
    nome: 'Bruno',
    iniciais: 'BR',
    cor: '#000',
    especialidades: 'Corte',
    notaMedia: 4.9,
    avaliacoes: 10,
    horario: '',
    diasTrabalho: [0, 1, 2, 3, 4, 5, 6],
    inicioMin: 540,
    fimMin: 1140,
    ativo: true,
  },
  servico: {
    id: 's1',
    nome: 'Corte',
    duracaoMin: 30,
    preco: 50,
    comissaoPct: 0,
    tipo: 'servico',
    ativo: true,
    cobrePorAssinatura: false,
  },
  extras: [] as {
    id: string
    nome: string
    duracaoMin: number
    preco: number
    comissaoPct: number
    tipo: string
    ativo: boolean
    cobrePorAssinatura: boolean
  }[],
  /** Lista de profissionais já carregada (habilita pular o passo com um só). */
  barbeirosCarregados: false,
  outrosBarbeiros: [] as {
    id: string
    nome: string
    iniciais: string
    cor: string
    especialidades: string
    notaMedia: number
    avaliacoes: number
    horario: string
    diasTrabalho: number[]
    inicioMin: number
    fimMin: number
    ativo: boolean
  }[],
  agendamentos: [] as Agendamento[],
  disponibilidade: undefined as {slots: {inicioMin: number; hora: string}[]} | undefined,
  mutate: vi.fn(),
  updateMutate: vi.fn(),
  metodos: { pix: true, cartao: false } as {
    pix: boolean
    cartao: boolean
    local?: boolean
    bloqueado?: boolean
  },
  atualizarPerfil: vi.fn(),
  appointmentSettings: { allowNoPreference: true },
  membershipBenefit: {
    isSubscriber: false,
    subscriptionId: null,
    subscriptionStatus: null,
    planId: null,
    planName: null,
    serviceCovered: false,
    canUse: false,
    unlimited: false,
    limit: null,
    used: 0,
    remaining: 0,
    cycleStartsAt: null,
    cycleEndsAt: null,
    message: 'Você não possui uma assinatura ativa.',
  } as MembershipBenefit,
  /** Reconsulta do benefício em andamento (o saldo anterior não pode valer). */
  beneficioReconsultando: false,
  beneficioErro: false,
}))

vi.mock('@/features/catalogo/api', () => ({
  useServicos: () => ({ data: [fx.servico, ...fx.extras] }),
  useBarbeiros: () => ({
    data: [fx.barbeiro, ...fx.outrosBarbeiros],
    isSuccess: fx.barbeirosCarregados,
  }),
}))
vi.mock('@/features/configuracoes/api', () => ({
  useBarbearia: () => ({ data: fx.barbearia }),
  useAppointmentSettings: () => ({ data: fx.appointmentSettings }),
}))
vi.mock('@/features/agenda/api', () => ({
  useAgendamentos: () => ({ data: fx.agendamentos }),
  // Sem resposta do servidor ainda: a grade local (expediente) decide.
  useDisponibilidade: () => ({ data: fx.disponibilidade }),
  useCreateAgendamento: () => ({ mutate: fx.mutate, isPending: false }),
  useUpdateAgendamento: () => ({ mutate: fx.updateMutate, isPending: false }),
}))
vi.mock('@/features/auth/api', () => ({
  atualizarPerfilCliente: (...args: unknown[]) => fx.atualizarPerfil(...args),
}))
vi.mock('@/features/assinaturas/api', () => ({
  useMembershipBenefit: () => ({
    data: fx.membershipBenefit,
    isLoading: false,
    isFetching: fx.beneficioReconsultando,
    isError: fx.beneficioErro,
    error: fx.beneficioErro ? new ApiError(500, 'Falha ao consultar assinatura.') : null,
    refetch: vi.fn(),
  }),
}))
vi.mock('./payment-api', () => ({
  useMetodosPagamento: () => ({ data: fx.metodos }),
}))

const cliente: Cliente = {
  id: 'c1',
  nome: 'Cliente',
  telefone: '(11) 90000-0000',
  email: 'c@x.com',
  clienteDesde: '2023-01-01',
  visitas: 0,
  faltas: 0,
  fidelidadeSelos: 0,
  creditos: 0,
}

function renderWizard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/agendar']}>
        <BookingWizardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function primeiroSlotLivre(): HTMLElement {
  const slots = screen
    .getAllByRole('button')
    .filter((b) => /^\d{1,2}:\d{2}$/.test((b.textContent || '').trim()) && !(b as HTMLButtonElement).disabled)
  return slots[0]
}

describe('BookingWizardPage', () => {
  beforeEach(() => {
    fx.mutate.mockReset()
    fx.extras = []
    fx.agendamentos = []
    fx.disponibilidade = undefined
    fx.servico.duracaoMin = 30
    fx.updateMutate.mockReset()
    fx.atualizarPerfil.mockReset()
    fx.atualizarPerfil.mockResolvedValue({ ...cliente, cpf: '11144477735' })
    fx.metodos = { pix: true, cartao: false }
    fx.barbearia.regras.allowNoPreference = true
    Object.assign(fx.membershipBenefit, {
      isSubscriber: false,
      subscriptionId: null,
      subscriptionStatus: null,
      planId: null,
      planName: null,
      serviceCovered: false,
      canUse: false,
      unlimited: false,
      limit: null,
      used: 0,
      remaining: 0,
      cycleStartsAt: null,
      cycleEndsAt: null,
      message: 'Você não possui uma assinatura ativa.',
      professionals: undefined,
      professionalRule: undefined,
      professionalMessage: undefined,
      adicionais: undefined,
    })
    fx.beneficioReconsultando = false
    fx.beneficioErro = false
    useBookingStore.getState().reset()
    seedAuthState({ clienteToken: 't', cliente })
    fx.barbeirosCarregados = false
    fx.outrosBarbeiros = []
  })
  afterEach(() => vi.clearAllMocks())

  it('reagendar ignora só a própria reserva de 45min e mantém o conflito de terceiros', async () => {
    fx.servico.duracaoMin = 45
    const dia = format(new Date(Date.now() + 3 * 86400000), 'yyyy-MM-dd')
    fx.agendamentos = [
      {id: 'minha', clienteId: 'c1', clienteNome: 'Cliente', servicoId: 's1', servicoNome: 'Corte', barbeiroId: 'b1', data: dia, inicioMin: 720, duracaoMin: 45, status: 'confirmado', pago: false, assinante: false},
      {id: 'terceiro', clienteId: 'c2', clienteNome: 'Outro', servicoId: 's1', servicoNome: 'Corte', barbeiroId: 'b1', data: dia, inicioMin: 840, duracaoMin: 45, status: 'confirmado', pago: false, assinante: false},
    ]
    useBookingStore.getState().iniciarReagendamento({id: 'minha', servicoId: 's1', barbeiroId: 'b1', dia})
    const user = userEvent.setup()
    renderWizard()
    expect(screen.getByRole('button', {name: '12:30'})).toBeEnabled()
    expect(screen.getByRole('button', {name: '13:30'})).toBeDisabled()
    await user.click(screen.getByRole('button', {name: '12:30'}))
    await user.click(screen.getByRole('button', {name: 'Continuar'}))
    await user.click(screen.getByRole('button', {name: 'Confirmar reagendamento'}))
    expect(fx.updateMutate).toHaveBeenCalledWith({id: 'minha', patch: expect.objectContaining({inicioMin: 750, duracaoMin: 45})}, expect.anything())
    expect(fx.mutate).not.toHaveBeenCalled()
  })

  it('reagendamento usa a disponibilidade autorizada quando a ocupação não expõe IDs', () => {
    fx.servico.duracaoMin = 45
    const dia = format(new Date(Date.now() + 3 * 86400000), 'yyyy-MM-dd')
    fx.agendamentos = [
      {barbeiroId: 'b1', inicioMin: 720, duracaoMin: 45, status: 'confirmado'},
      {barbeiroId: 'b1', inicioMin: 840, duracaoMin: 45, status: 'confirmado'},
    ] as Agendamento[]
    fx.disponibilidade = {slots: [{inicioMin: 750, hora: '12:30'}]}
    useBookingStore.getState().iniciarReagendamento({id: 'minha', servicoId: 's1', barbeiroId: 'b1', dia})
    renderWizard()
    expect(screen.getByRole('button', {name: '12:30'})).toBeEnabled()
    expect(screen.getByRole('button', {name: '13:30'})).toBeDisabled()
  })

  it('agendamento novo mantém a ocupação redigida enquanto aguarda o servidor', () => {
    fx.servico.duracaoMin = 45
    const dia = format(new Date(Date.now() + 3 * 86400000), 'yyyy-MM-dd')
    fx.agendamentos = [{barbeiroId: 'b1', inicioMin: 720, duracaoMin: 45, status: 'confirmado'}] as Agendamento[]
    useBookingStore.setState({step: 3, servicoId: 's1', barbeiroId: 'b1', dia})
    renderWizard()
    expect(screen.getByRole('button', {name: '12:30'})).toBeDisabled()
  })

  it('erro 500 ao consultar benefício permite pagamento avulso somente após escolha expressa', async () => {
    fx.beneficioErro = true
    Object.assign(fx.membershipBenefit, {isSubscriber: true, serviceCovered: true, canUse: true})
    useBookingStore.setState({step: 4, servicoId: 's1', barbeiroId: 'b1', dia: '2099-01-01', horario: '10:00'})
    const user = userEvent.setup(); renderWizard()
    expect(screen.getByText('Não foi possível consultar sua assinatura.')).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: /Pagar na barbearia/})).not.toBeInTheDocument()
    expect(fx.mutate).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', {name: 'Continuar com pagamento avulso'}))
    expect(screen.queryByRole('button', {name: 'Confirmar agendamento'})).not.toBeInTheDocument()
    expect(screen.getByText('R$ 50,00')).toBeInTheDocument()
    expect(fx.mutate).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', {name: /Pagar na barbearia/}))
    expect(fx.mutate).toHaveBeenCalledWith(expect.objectContaining({formaPagamento: 'local', pago: false, assinante: false}), expect.anything())
  })

  it('erro do benefício no reagendamento mantém o pagamento existente sem oferecer conversão avulsa', () => {
    fx.beneficioErro = true
    useBookingStore.setState({step: 4, reagendamentoId: 'a1', reagendamentoUsaPlano: true, servicoId: 's1', barbeiroId: 'b1', dia: '2099-01-01', horario: '10:00'})
    renderWizard()
    expect(screen.getByRole('button', {name: 'Confirmar reagendamento'})).toBeDisabled()
    expect(screen.queryByRole('button', {name: 'Continuar com pagamento avulso'})).not.toBeInTheDocument()
    expect(fx.updateMutate).not.toHaveBeenCalled()
    expect(fx.mutate).not.toHaveBeenCalled()
  })

  it('sem preferência oferece somente horários de profissionais cobertos com saldo; avulso exige escolha', async () => {
    fx.outrosBarbeiros = [{ ...fx.barbeiro, id: 'b2', nome: 'Caio', inicioMin: 1080 }]
    Object.assign(fx.membershipBenefit, {
      isSubscriber: true,
      serviceCovered: true,
      canUse: true,
      professionals: [
        {
          barberId: 'b1',
          barberName: 'Bruno',
          eligible: true,
          canUse: false,
          remaining: 0,
          message: 'Cota esgotada',
        },
        {
          barberId: 'b2',
          barberName: 'Caio',
          eligible: true,
          canUse: true,
          remaining: 2,
          message: null,
        },
      ],
    })
    useBookingStore.setState({
      step: 3,
      servicoId: 's1',
      barbeiroId: 'any',
      dia: '2099-01-01',
    })
    const user = userEvent.setup()
    renderWizard()
    expect(screen.queryByRole('button', { name: '09:00' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '18:00' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: '18:00' }))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByRole('button', { name: 'Confirmar agendamento' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pagar na barbearia/ })).not.toBeInTheDocument()
  })

  it('reagendamento com plano sem cobertura mantém confirmação bloqueada e permite escolher outro profissional', async () => {
    fx.outrosBarbeiros = [{ ...fx.barbeiro, id: 'b2', nome: 'Caio' }]
    Object.assign(fx.membershipBenefit, {
      isSubscriber: true,
      serviceCovered: true,
      canUse: false,
      message: 'Cota deste profissional esgotada.',
    })
    useBookingStore.getState().iniciarReagendamento({
      id: 'a1',
      servicoId: 's1',
      barbeiroId: 'b1',
      dia: '2099-01-01',
      usaPlano: true,
    })
    const user = userEvent.setup()
    renderWizard()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Profissional do reagendamento' }), 'b2')
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByRole('button', { name: 'Confirmar reagendamento' })).toBeDisabled()
    expect(fx.updateMutate).not.toHaveBeenCalled()
    expect(fx.mutate).not.toHaveBeenCalled()
  })

  it('com um só profissional, pula a escolha e vai direto à data e horário', async () => {
    fx.barbeirosCarregados = true
    const user = userEvent.setup()
    renderWizard()

    expect(screen.getByText('Passo 1 de 3')).toBeInTheDocument()
    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    expect(screen.getByText('Data e horário')).toBeInTheDocument()
    expect(screen.getByText('Passo 2 de 3')).toBeInTheDocument()
    expect(useBookingStore.getState().barbeiroId).toBe('b1')
    expect(screen.queryByText('Escolha o profissional')).not.toBeInTheDocument()

    // Voltar também pula o passo: retorna à escolha do serviço.
    await user.click(screen.getAllByRole('button')[0])
    expect(screen.getByText('Escolha o serviço')).toBeInTheDocument()
  })

  it('com mais de um profissional, mantém a escolha', async () => {
    fx.barbeirosCarregados = true
    fx.outrosBarbeiros = [{ ...fx.barbeiro, id: 'b2', nome: 'Caio', iniciais: 'CA' }]
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('Escolha o profissional')).toBeInTheDocument()
    expect(screen.getByText('Passo 2 de 4')).toBeInTheDocument()
  })

  it('conflito de concorrência (409) volta ao passo do horário, limpa o horário e preserva serviço/profissional', async () => {
    fx.mutate.mockImplementation((_p: unknown, opts: { onError?: (e: unknown) => void }) =>
      opts?.onError?.(new ApiError(409, 'Este horário acabou de ser reservado.')),
    )
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Bruno'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    expect(screen.getByText('Confirme seu agendamento')).toBeInTheDocument()
    await user.click(screen.getByText('Pagar na barbearia'))

    // Voltou ao passo do horário; horário limpo; serviço/profissional preservados.
    await waitFor(() => expect(screen.getByText('Data e horário')).toBeInTheDocument())
    expect(useBookingStore.getState().horario).toBe('')
    expect(useBookingStore.getState().servicoId).toBe('s1')
    expect(useBookingStore.getState().barbeiroId).toBe('b1')
  })

  it('reagenda o registro existente por PATCH sem criar outro agendamento ou cobrar novamente', async () => {
    fx.updateMutate.mockImplementation((_p: unknown, opts: { onSuccess?: () => void }) => opts?.onSuccess?.())
    useBookingStore.getState().iniciarReagendamento({
      id: 'a1',
      servicoId: 's1',
      barbeiroId: 'b1',
      dia: '2099-01-01',
    })
    const user = userEvent.setup()
    renderWizard()

    expect(screen.getByText('Escolha a nova data e horário')).toBeInTheDocument()
    expect(screen.queryByText('Escolha o serviço')).not.toBeInTheDocument()
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    expect(screen.getByText('Confirme o reagendamento')).toBeInTheDocument()
    expect(screen.queryByText('Pagamento')).not.toBeInTheDocument()
    expect(screen.queryByText('Pagar na barbearia')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmar reagendamento' }))

    expect(fx.updateMutate).toHaveBeenCalledTimes(1)
    expect(fx.updateMutate.mock.calls[0][0]).toEqual({
      id: 'a1',
      patch: expect.objectContaining({
        inicioMin: expect.any(Number),
        duracaoMin: 30,
      }),
    })
    expect(fx.mutate).not.toHaveBeenCalled()
  })

  it('"sem preferência" envia barbeiroId="any" ao backend', async () => {
    fx.mutate.mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) =>
      opts?.onSuccess?.({ id: 'a1' }),
    )
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Qualquer disponível'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Pagar na barbearia'))

    expect(fx.mutate).toHaveBeenCalledTimes(1)
    const payload = fx.mutate.mock.calls[0][0] as { barbeiroId: string }
    expect(payload.barbeiroId).toBe('any')
  })

  it('não oferece "Qualquer disponível" quando a política da barbearia proíbe', async () => {
    fx.barbearia.regras.allowNoPreference = false
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    expect(screen.queryByText('Qualquer disponível')).not.toBeInTheDocument()
    expect(screen.getByText('Bruno')).toBeInTheDocument()
  })

  async function irAtePagamento(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Bruno'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
  }

  it('cartão aceito pela barbearia: leva à tela do cartão sem criar agendamento ainda', async () => {
    fx.metodos = { pix: true, cartao: true }
    const user = userEvent.setup()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/agendar']}>
          <Routes>
            <Route path="/agendar" element={<BookingWizardPage />} />
            <Route path="/agendar/cartao" element={<div>tela do cartão</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await irAtePagamento(user)

    expect(screen.getByText('Crédito à vista — confirmação imediata')).toBeInTheDocument()
    await user.click(screen.getByText('Pagar com cartão').closest('button')!)

    expect(await screen.findByText('tela do cartão')).toBeInTheDocument()
    expect(useBookingStore.getState().formaPagamento).toBe('cartao')
    // O agendamento só é criado na tela do cartão, na hora de pagar.
    expect(fx.mutate).not.toHaveBeenCalled()
  })

  it('cartão está indisponível: não cria agendamento nem sinaliza sucesso financeiro', async () => {
    fx.mutate.mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) =>
      opts?.onSuccess?.({ id: 'a1' }),
    )
    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    expect(screen.getByText('Método ainda não disponível')).toBeInTheDocument()
    const cartao = screen.getByText('Pagar com cartão').closest('button')!
    expect(cartao).toBeDisabled()

    await user.click(cartao)
    expect(fx.mutate).not.toHaveBeenCalled()
    // Continua no passo 4 — não navegou para nenhuma tela de "confirmado".
    expect(screen.getByText('Confirme seu agendamento')).toBeInTheDocument()
  })

  it('cliente antigo informa CPF antes de criar a reserva PIX', async () => {
    fx.mutate.mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) =>
      opts?.onSuccess?.({ id: 'a1' }),
    )
    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    expect(screen.getByLabelText('CPF para gerar o PIX')).toBeInTheDocument()
    await user.type(screen.getByLabelText('CPF para gerar o PIX'), '11144477735')
    await user.click(screen.getByText('Pagar agora com PIX'))

    await waitFor(() =>
      expect(fx.atualizarPerfil).toHaveBeenCalledWith(expect.objectContaining({ cpf: '11144477735' })),
    )
    await waitFor(() => expect(fx.mutate).toHaveBeenCalledTimes(1))
  })

  it('CPF inválido não cria reserva PIX', async () => {
    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    await user.type(screen.getByLabelText('CPF para gerar o PIX'), '12345678900')
    await user.click(screen.getByText('Pagar agora com PIX'))

    expect(fx.atualizarPerfil).not.toHaveBeenCalled()
    expect(fx.mutate).not.toHaveBeenCalled()
  })

  it('bloqueia cliques repetidos e mostra feedback enquanto prepara o PIX', async () => {
    seedAuthState({
      clienteToken: 't',
      cliente: { ...cliente, cpf: '11144477735' },
    })
    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    const botaoPix = screen.getByRole('button', {
      name: /Pagar agora com PIX/i,
    })
    await user.dblClick(botaoPix)

    expect(fx.mutate).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: /Preparando PIX/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Preparando PIX/i })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Aguarde, não feche esta tela')).toBeInTheDocument()

    const pagamentoLocal = screen.getByRole('button', {
      name: /Pagar na barbearia/i,
    })
    expect(pagamentoLocal).toBeDisabled()
    await user.click(pagamentoLocal)
    expect(fx.mutate).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '←' })).toBeDisabled()
  })

  it('assinante com benefício disponível agenda pelo plano sem seletor de simulação', async () => {
    Object.assign(fx.membershipBenefit, {
      isSubscriber: true,
      subscriptionId: 'as1',
      subscriptionStatus: 'ativo',
      planId: 'p2',
      planName: 'Plano Clube',
      serviceCovered: true,
      canUse: true,
      unlimited: false,
      limit: 4,
      used: 0,
      remaining: 4,
      message: null,
    })
    fx.mutate.mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) =>
      opts?.onSuccess?.({ id: 'a1' }),
    )

    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    expect(screen.queryByText(/Simular cliente/i)).not.toBeInTheDocument()
    expect(screen.getByText('Incluído no Plano Clube — sem custo adicional')).toBeInTheDocument()
    expect(screen.getByText('4 de 4 uso(s) disponível(is) neste ciclo.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }))

    const payload = fx.mutate.mock.calls[0][0] as {
      formaPagamento: string
      assinante: boolean
      pago: boolean
    }
    expect(payload.formaPagamento).toBe('plano')
    expect(payload.assinante).toBe(false)
    expect(payload.pago).toBe(false)
  })

  it('assinante sem cobertura vê o motivo e segue pelo fluxo avulso', async () => {
    Object.assign(fx.membershipBenefit, {
      isSubscriber: true,
      subscriptionId: 'as1',
      subscriptionStatus: 'ativo',
      planId: 'p2',
      planName: 'Plano Clube',
      serviceCovered: false,
      canUse: false,
      message: 'Este serviço não está incluído no Plano Clube.',
    })

    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    expect(screen.getByText('Plano Clube ativo')).toBeInTheDocument()
    expect(screen.getByText('Este serviço não está incluído no Plano Clube.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Pagar agora com PIX/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Pagar na barbearia/i })).toBeInTheDocument()
  })

  it('conflito (409) no fluxo "sem preferência" também volta ao passo do horário', async () => {
    fx.mutate.mockImplementation((_p: unknown, opts: { onError?: (e: unknown) => void }) =>
      opts?.onError?.(new ApiError(409, 'Este horário acabou de ser reservado.')),
    )
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Qualquer disponível'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('Confirme seu agendamento')).toBeInTheDocument()
    await user.click(screen.getByText('Pagar na barbearia'))

    await waitFor(() => expect(screen.getByText('Data e horário')).toBeInTheDocument())
    expect(useBookingStore.getState().horario).toBe('')
    expect(useBookingStore.getState().barbeiroId).toBe('any') // preserva "sem preferência"
  })

  it('política que rejeita "sem preferência" volta à escolha do profissional', async () => {
    fx.mutate.mockImplementation((_p: unknown, opts: { onError?: (e: unknown) => void }) =>
      opts?.onError?.(
        new ApiError(422, 'Escolha um profissional.', {
          barbeiroId: ['Escolha um profissional.'],
        }),
      ),
    )
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Qualquer disponível'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Pagar na barbearia'))

    await waitFor(() => expect(screen.getByText('Escolha o profissional')).toBeInTheDocument())
    expect(useBookingStore.getState().barbeiroId).toBe('')
    expect(useBookingStore.getState().horario).toBe('')
  })

  it('"pagar na barbearia" registra a forma como local (sucesso honesto, sem pagamento)', async () => {
    fx.mutate.mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) =>
      opts?.onSuccess?.({ id: 'a1' }),
    )
    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)
    await user.click(screen.getByText('Pagar na barbearia'))

    expect(fx.mutate).toHaveBeenCalledTimes(1)
    const payload = fx.mutate.mock.calls[0][0] as {
      pago: boolean
      formaPagamento: string
    }
    expect(payload.pago).toBe(false)
    expect(payload.formaPagamento).toBe('local')
    // A forma precisa ir para o store, senão a tela de sucesso mente ("pago").
    expect(useBookingStore.getState().formaPagamento).toBe('local')
  })
  it('pelo plano com extras: o coberto entra no plano e o resto fica para pagar na barbearia', async () => {
    const extra = (id: string, nome: string, duracaoMin: number, preco: number) => ({
      id, nome, duracaoMin, preco, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false,
    })
    fx.extras = [extra('s2', 'Barba', 20, 30), extra('s3', 'Sobrancelha', 10, 15)]
    Object.assign(fx.membershipBenefit, {
      isSubscriber: true, subscriptionId: 'as1', subscriptionStatus: 'ativo', planId: 'p2', planName: 'Plano Clube',
      serviceCovered: true, canUse: true, unlimited: true, limit: null, used: 0, remaining: null, message: null,
      adicionais: [{ servicoId: 's2', coberto: true }, { servicoId: 's3', coberto: false }],
    })
    fx.mutate.mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) =>
      opts?.onSuccess?.({ id: 'a1' }),
    )
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('checkbox', { name: /Barba/ }))
    await user.click(screen.getByRole('checkbox', { name: /Sobrancelha/ }))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Bruno'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    expect(screen.getByText('Pelo Plano Clube: Corte, Barba')).toBeInTheDocument()
    expect(screen.getByText(/A pagar na barbearia: Sobrancelha · R\$\s15,00/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }))

    const payload = fx.mutate.mock.calls[0][0] as { formaPagamento: string; servicosAdicionais: string[] }
    expect(payload.formaPagamento).toBe('plano')
    expect(payload.servicosAdicionais).toEqual(['s2', 's3'])
  })

  it('pelo plano, a diferença pode ser paga agora com PIX (o horário é criado pelo plano)', async () => {
    seedAuthState({ clienteToken: 't', cliente: { ...cliente, cpf: '11144477735' } })
    const extra = (id: string, nome: string, duracaoMin: number, preco: number) => ({
      id, nome, duracaoMin, preco, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false,
    })
    fx.extras = [extra('s3', 'Sobrancelha', 10, 15)]
    fx.metodos = { pix: true, cartao: true }
    Object.assign(fx.membershipBenefit, {
      isSubscriber: true, subscriptionId: 'as1', subscriptionStatus: 'ativo', planId: 'p2', planName: 'Plano Clube',
      serviceCovered: true, canUse: true, unlimited: true, limit: null, used: 0, remaining: null, message: null,
      adicionais: [{ servicoId: 's3', coberto: false }],
    })
    fx.mutate.mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) =>
      opts?.onSuccess?.({ id: 'a-dif' }),
    )
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('checkbox', { name: /Sobrancelha/ }))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Bruno'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    const escolha = screen.getByRole('group', { name: /Como pagar a diferença/ })
    expect(within(escolha).getByRole('radio', { name: /Na barbearia/ })).toBeChecked()
    await user.click(within(escolha).getByRole('radio', { name: /PIX agora/ }))
    await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }))

    expect((fx.mutate.mock.calls[0][0] as { formaPagamento: string }).formaPagamento).toBe('plano')
    expect(useBookingStore.getState().agendamentoCriadoId).toBe('a-dif')
  })

  it('pelo plano sem CPF, a diferença fica para pagar na barbearia', async () => {
    const extra = { id: 's3', nome: 'Sobrancelha', duracaoMin: 10, preco: 15, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false }
    fx.extras = [extra]
    fx.metodos = { pix: true, cartao: true }
    Object.assign(fx.membershipBenefit, {
      isSubscriber: true, subscriptionId: 'as1', subscriptionStatus: 'ativo', planId: 'p2', planName: 'Plano Clube',
      serviceCovered: true, canUse: true, unlimited: true, limit: null, used: 0, remaining: null, message: null,
      adicionais: [{ servicoId: 's3', coberto: false }],
    })
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('checkbox', { name: /Sobrancelha/ }))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Bruno'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    expect(screen.getByText(/Para pagar online, cadastre seu CPF/)).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /PIX agora/ })).not.toBeInTheDocument()
  })

  it('soma serviços adicionais no mesmo horário e envia os ids ao backend', async () => {
    fx.extras = [
      {
        id: 's2',
        nome: 'Barba',
        duracaoMin: 20,
        preco: 30,
        comissaoPct: 0,
        tipo: 'servico',
        ativo: true,
        cobrePorAssinatura: false,
      },
    ]
    fx.mutate.mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) =>
      opts?.onSuccess?.({ id: 'a1' }),
    )
    const user = userEvent.setup()
    renderWizard()

    await user.click(screen.getByText('Corte'))
    await user.click(screen.getByRole('checkbox', { name: /Barba/ }))
    expect(screen.getByText(/Total do horário · 50 min/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(screen.getByText('Bruno'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    await user.click(primeiroSlotLivre())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    expect(screen.getByText('Corte + Barba')).toBeInTheDocument()
    expect(screen.getByText('50 min')).toBeInTheDocument()
    await user.click(screen.getByText('Pagar na barbearia'))

    const payload = fx.mutate.mock.calls[0][0] as {
      servicoNome: string
      servicosAdicionais: string[]
      duracaoMin: number
    }
    expect(payload.servicosAdicionais).toEqual(['s2'])
    expect(payload.servicoNome).toBe('Corte + Barba')
    expect(payload.duracaoMin).toBe(50)
  })

  it('com sinal obrigatório, não oferece "pagar na barbearia"', async () => {
    fx.metodos = { pix: true, cartao: true, local: false }
    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    expect(screen.queryByText('Pagar na barbearia')).not.toBeInTheDocument()
    expect(screen.getByText(/pede um pagamento online/i)).toBeInTheDocument()
    expect(screen.getByText('Pagar agora com PIX')).toBeInTheDocument()
  })

  it('cliente bloqueado vê o aviso e nenhuma forma de pagamento', async () => {
    fx.metodos = { pix: true, cartao: true, local: true, bloqueado: true }
    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    expect(screen.getByRole('alert')).toHaveTextContent(/agendamento online indisponível/i)
    expect(screen.getByText('Pagar agora com PIX').closest('div.hidden')).not.toBeNull()
  })
  it('barbearia sem PIX online: não oferece "Pagar agora com PIX"', async () => {
    fx.metodos = { pix: false, cartao: false }
    const user = userEvent.setup()
    renderWizard()
    await irAtePagamento(user)

    expect(screen.queryByText('Pagar agora com PIX')).not.toBeInTheDocument()
    expect(screen.getByText('Pagar na barbearia')).toBeInTheDocument()
  })

  describe('plano de outra unidade da rede', () => {
    const beneficioDeRede = {
      isSubscriber: true,
      subscriptionId: null,
      subscriptionStatus: 'ativo',
      planId: 'p-origem',
      planName: 'Clube Rede',
      serviceCovered: true,
      canUse: true,
      unlimited: false,
      limit: 4,
      used: 3,
      remaining: 1,
      cycleEndsAt: '2026-10-31',
      message: null,
      origem: 'rede',
      redeOrigemNome: 'Unidade Centro',
    } as const

    it('mostra o saldo global e a unidade de origem e agenda pelo plano (servidor revalida)', async () => {
      Object.assign(fx.membershipBenefit, beneficioDeRede)
      const user = userEvent.setup()
      renderWizard()
      await irAtePagamento(user)

      expect(screen.getByText('Incluído no Clube Rede — sem custo adicional')).toBeInTheDocument()
      expect(screen.getByText('Plano da unidade Unidade Centro, usado nesta unidade.')).toBeInTheDocument()
      expect(screen.getByText('1 de 4 uso(s) disponível(is) neste ciclo.')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Confirmar agendamento' }))

      const payload = fx.mutate.mock.calls[0][0] as {
        formaPagamento: string
        pago: boolean
        servicoId: string
      }
      expect(payload.formaPagamento).toBe('plano')
      expect(payload.pago).toBe(false)
      // Serviço LOCAL desta unidade: nada é trocado pelo da origem.
      expect(payload.servicoId).toBe('s1')
    })

    it('saldo esgotado ou vínculo bloqueado: não oferece o plano e segue pelo fluxo avulso', async () => {
      Object.assign(fx.membershipBenefit, {
        ...beneficioDeRede,
        canUse: false,
        remaining: 0,
        used: 4,
        message: 'Você já usou todos os serviços do plano neste ciclo.',
      })
      const user = userEvent.setup()
      renderWizard()
      await irAtePagamento(user)

      expect(screen.queryByRole('button', { name: 'Confirmar agendamento' })).not.toBeInTheDocument()
      expect(screen.getByText('Você já usou todos os serviços do plano neste ciclo.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Pagar na barbearia/i })).toBeInTheDocument()
    })

    it('durante a reconsulta do benefício não usa o saldo anterior', async () => {
      Object.assign(fx.membershipBenefit, beneficioDeRede)
      fx.beneficioReconsultando = true
      useBookingStore.setState({
        step: 4,
        servicoId: 's1',
        barbeiroId: 'b1',
        dia: '2099-01-01',
        horario: '10:00',
      })
      renderWizard()

      expect(screen.getByText(/Consultando os benefícios do seu plano/)).toBeInTheDocument()
      expect(screen.queryByText(/Incluído no Clube Rede/)).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Confirmar agendamento' })).not.toBeInTheDocument()
    })
  })
})
