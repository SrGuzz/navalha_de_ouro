import { http, HttpResponse } from 'msw'
import { billingHandlers } from './billing'
import { extratoHandlers } from './extrato'
import { relatoriosClientesHandlers } from './relatoriosClientes'
import { relatoriosPainelHandlers } from './relatoriosPainel'
import { despesasHandlers } from './despesas'
import { notasHandlers } from './notas'
import { barbeiros as barbeirosSeed } from './data/barbeiros'
import { servicos as servicosSeed } from './data/servicos'
import { clientes as clientesSeed } from './data/clientes'
import { agendamentos as agendamentosSeed } from './data/agendamentos'
import { planos as planosSeed } from './data/planos'
import { produtos as produtosSeed } from './data/produtos'
import { assinantes as assinantesSeed } from './data/assinantes'
import { comandas as comandasSeed } from './data/comandas'
import { usuarios as usuariosSeed } from './data/usuarios'
import { barbearia as barbeariaSeed } from './data/barbearia'
import { diaDaSemanaISO, janelaDoDia, rotuloEscala, DIAS_CURTOS } from '@/lib/expediente'
import type {
  Agendamento,
  Barbeiro,
  Cliente,
  Comanda,
  ComandaItem,
  MembershipBenefit,
  Notificacao,
  PlanoAssinatura,
  Produto,
  Servico,
  Usuario,
} from '@/types/domain'
import type { PedidoEspera, PeriodoEspera, StatusEspera } from '@/features/lista-espera/api'

// mutable in-memory copies so writes persist for the session
const barbeiros = barbeirosSeed.map((b) => ({ ...b }))
// Aparência do site na demo (o site lê de /api/barbearia).
const ajustesDeCreditoDemo: { clienteId: string; operacao: 'adicionar' | 'remover'; valor: number; saldo: number; motivo: string; por: string; em: string }[] = []
const aparenciaDemo: { tema: 'escuro' | 'claro' | 'automatico'; corDestaque: string | null } = { tema: 'escuro', corDestaque: null }
type TemaDemo = { id: string; nome: string; tema: 'escuro' | 'claro' | 'automatico'; corDestaque: string | null }
// Galeria de temas da demo: salvar não publica; aplicar copia para aparenciaDemo (o que o site lê).
const temasDemo: TemaDemo[] = []
let temaAtivoDemo = 'padrao'
// Modo do Tema padrão na demo (nome e cor fixos).
let modoPadraoDemo: TemaDemo['tema'] = 'escuro'
function aplicarTemaDemo(id: string) {
  const tema = temasDemo.find((t) => t.id === id)
  temaAtivoDemo = tema ? tema.id : 'padrao'
  Object.assign(aparenciaDemo, tema ? { tema: tema.tema, corDestaque: tema.corDestaque } : { tema: modoPadraoDemo, corDestaque: null })
}
function galeriaDemo() {
  return {
    ...aparenciaDemo,
    permitido: true,
    ativoId: temaAtivoDemo,
    limite: 3,
    temas: [
      { id: 'padrao', nome: 'Tema padrão', tema: modoPadraoDemo, corDestaque: null, padrao: true },
      ...temasDemo.map((t) => ({ ...t, padrao: false })),
    ],
  }
}
const barbearia = { ...barbeariaSeed, horarios: barbeariaSeed.horarios.map((h) => ({ ...h })), aparencia: aparenciaDemo }
const clientes = [...clientesSeed]
const agendamentos = [...agendamentosSeed]
const servicos = servicosSeed.map((s) => ({ ...s }))
const planos = planosSeed.map((p) => ({ ...p }))
const produtos = produtosSeed.map((p) => ({ ...p }))
const assinantes = assinantesSeed.map((a) => ({ ...a }))
const comandas = comandasSeed.map((c) => ({ ...c, itens: [...c.itens] }))
const usuarios = usuariosSeed.map((u) => ({ ...u }))
const listaEspera: PedidoEspera[] = []
const protecaoFaltas = {
  sinalObrigatorio: 'nao' as 'nao' | 'todos' | 'faltosos',
  faltasParaSinal: 1,
  faltasParaBloqueio: null as number | null,
  cancelamentoTardio: 'bloquear' as 'bloquear' | 'reter_sinal',
  cancellationLimitHours: 2,
  pagamentoOnlineAtivo: false,
}

// Estado do caixa (sessão do dia) — em memória para a demo.
const round2 = (n: number) => Math.round(n * 100) / 100
let caixaState = {
  aberto: false,
  id: '',
  abertoPorNome: '',
  valorInicial: 0,
  abertoEm: '',
  totais: { pix: 0, dinheiro: 0, cartao: 0, credito: 0 },
  sangrias: 0,
  suprimentos: 0,
}

function resumoCaixa() {
  if (!caixaState.aberto) return { aberto: false }
  const t = caixaState.totais
  return {
    aberto: true,
    id: caixaState.id,
    abertoPorNome: caixaState.abertoPorNome,
    valorInicial: caixaState.valorInicial,
    abertoEm: caixaState.abertoEm,
    totais: { ...t, total: round2(t.pix + t.dinheiro + t.cartao + t.credito) },
    sangrias: caixaState.sangrias,
    suprimentos: caixaState.suprimentos,
    dinheiroEsperado: round2(caixaState.valorInicial + t.dinheiro + caixaState.suprimentos - caixaState.sangrias),
  }
}
const avaliacoes: Array<{
  id: string
  clienteId: string
  agendamentoId: string
  barbeiroId?: string
  estrelas: number
  comentario?: string
}> = []

// Configurações do tenant (Fase I) — estado em memória para a sessão do mock.
const appointmentSettings = {
  minAdvanceMinutes: 0,
  maxAdvanceDays: 60,
  slotMinutes: 30,
  allowCancellation: true,
  cancellationLimitHours: 2,
  reminderLeadMinutes: 1440,
  allowReschedule: true,
  allowNoPreference: true,
  requireVerifiedPhone: false,
}

const paymentSettings = {
  onlinePaymentEnabled: false,
  onlinePaymentAllowedByPlan: true,
  requireDeposit: false,
  depositType: 'fixed' as 'fixed' | 'percentage',
  depositValue: '0',
  autoConfirmAfterPayment: false,
  paymentExpirationMinutes: 30,
  hasActiveAccount: true, // demo: já há conta conectada
  asaasEnvironment: 'sandbox' as 'sandbox' | 'production',
  account: {
    provider: 'asaas', name: 'Navalha de Ouro (demo)', email: 'financeiro@navalha.demo', environment: 'sandbox',
    pix: true, cartao: true, webhook: true, connectedAt: '2026-10-01T12:00:00-03:00',
  } as null | {
    provider: string; name: string | null; email: string | null; environment: 'sandbox' | 'production' | null
    pix: boolean; cartao: boolean; webhook: boolean; connectedAt: string | null
  },
}

const whatsappSettings = {
  mode: 'platform' as 'platform' | 'tenant',
  configured: true,
  canUseCustom: true,
  account: { status: 'active', phoneNumber: '(11) 90000-0000', displayName: 'Barbearia' } as
    | { status: string; phoneNumber: string | null; displayName: string | null }
    | null,
  usage: { used: 128, limit: 1000 } as { used: number; limit: number | null },
  recentErrors: 0,
}

function delay(min = 150, max = 380) {
  const ms = Math.floor(Math.random() * (max - min)) + min
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function erro422(message: string) {
  return HttpResponse.json({ message, errors: {} }, { status: 422 })
}

/** Iniciais informadas, ou derivadas do nome — igual ao BarbeiroController. */
function iniciaisDe(body: Partial<Barbeiro>): string {
  const informadas = (body.iniciais ?? '').trim()
  if (informadas) return informadas.toUpperCase()

  return (body.nome ?? '')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/**
 * Espelha as regras do ServicoController. Na edição valida só os campos
 * presentes — o switch do card manda apenas `ativo`.
 */
function validarServico(body: Partial<Servico>, { criando = false } = {}) {
  const exigido = (campo: keyof Servico) => criando || body[campo] !== undefined

  if (exigido('nome') && (body.nome ?? '').trim().length < 2) {
    return erro422('O nome deve ter ao menos 2 caracteres.')
  }
  if (exigido('duracaoMin') && (body.duracaoMin ?? 0) < 5) {
    return erro422('A duração mínima é de 5 minutos.')
  }
  if (exigido('preco') && (body.preco ?? 0) < 0) {
    return erro422('O preço não pode ser negativo.')
  }
  if (exigido('comissaoPct')) {
    const pct = body.comissaoPct ?? 0
    if (pct < 0) return erro422('A comissão não pode ser negativa.')
    if (pct > 100) return erro422('A comissão não pode passar de 100%.')
  }
  if (exigido('tipo') && !['servico', 'combo'].includes(body.tipo ?? '')) {
    return erro422('Tipo inválido — use serviço ou combo.')
  }
  return null
}

function validarBarbeiro(body: Partial<Barbeiro>) {
  if ((body.nome ?? '').trim().length < 3) return erro422('O nome deve ter ao menos 3 caracteres.')
  if (!/^#[0-9A-Fa-f]{6}$/.test(body.cor ?? '')) return erro422('Cor inválida — use o formato #RRGGBB.')
  if ((body.especialidades ?? '').trim().length < 3) return erro422('Informe ao menos uma especialidade.')
  if ((body.diasTrabalho ?? []).length === 0) return erro422('Selecione ao menos um dia de trabalho.')
  // Espelha BarbeiroController::assertDiasDentroDoFuncionamento — a escala não
  // pode incluir um dia em que a unidade não abre.
  const fechados = (body.diasTrabalho ?? []).filter((d) => !barbearia.horarios[d]?.aberto)
  if (fechados.length) {
    return erro422(
      `A barbearia não abre em: ${fechados.map((d) => DIAS_CURTOS[d]).join(', ')}.` +
        ' Ajuste os dias de trabalho ou o horário de funcionamento da unidade.',
    )
  }
  if ((body.fimMin ?? 0) <= (body.inicioMin ?? 0)) return erro422('O término deve ser depois do início.')
  if ((body.iniciais ?? '').trim().length > 4) return erro422('As iniciais devem ter no máximo 4 caracteres.')
  return null
}

const PERFIS_STAFF = ['dono', 'gerente', 'barbeiro', 'recepcao']

/**
 * Espelha as regras do UserController — inclusive as que só aparecem em erro
 * (e-mail duplicado, barbeiro já vinculado, último dono), senão o mock deixaria
 * passar coisas que a API real recusa.
 *
 * @param atual null ao criar; o usuário sendo editado caso contrário.
 */
function validarUsuario(body: Partial<Usuario> & { senha?: string | null }, atual: Usuario | null) {
  const nome = (body.nome ?? '').trim()
  const email = (body.email ?? '').trim()
  const senha = (body.senha ?? '').trim()

  if (nome.length < 3) return erro422('O nome deve ter ao menos 3 caracteres.')
  if (!/^\S+@\S+\.\S+$/.test(email)) return erro422('E-mail inválido.')
  if (usuarios.some((u) => u.email === email && u.id !== atual?.id)) {
    return erro422('Já existe um usuário com esse e-mail.')
  }
  if (!atual && senha.length === 0) return erro422('Defina uma senha de acesso.')
  if (senha.length > 0 && senha.length < 8) return erro422('A senha deve ter ao menos 8 caracteres.')
  if (!body.perfil || !PERFIS_STAFF.includes(body.perfil)) return erro422('Perfil inválido.')

  if (body.perfil === 'barbeiro') {
    if (!body.barbeiroId) return erro422('Selecione o barbeiro vinculado a este login.')
    if (usuarios.some((u) => u.barbeiroId === body.barbeiroId && u.id !== atual?.id)) {
      return erro422('Este barbeiro já está vinculado a outro usuário.')
    }
  }

  if (atual?.perfil === 'dono' && body.perfil !== 'dono') {
    const outrosDonos = usuarios.filter((u) => u.perfil === 'dono' && u.id !== atual.id).length
    if (outrosDonos === 0) {
      return erro422('Este é o único usuário com perfil Dono — promova outro antes de alterar este.')
    }
  }

  return null
}

/** Espelha AgendamentoController::assertNaoNoPassado — usa o dia local. */
function dataNoPassado(data?: string): boolean {
  if (!data) return false
  const hoje = new Date()
  const hojeISO = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`
  return data < hojeISO
}

/** Espelha AgendamentoController::assertHorarioNaoPassou — só morde quando é hoje. */
function horarioDeHojeJaPassou(data?: string, inicioMin?: number): boolean {
  if (!data || inicioMin == null) return false
  const agora = new Date()
  const hojeISO = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`
  if (data !== hojeISO) return false
  return inicioMin < agora.getHours() * 60 + agora.getMinutes()
}

/**
 * Espelha AgendamentoController::assertDentroDoExpediente. Sem isto o mock
 * aceitaria dia fechado / de folga, escondendo o bug em desenvolvimento.
 */
function validarExpediente(data: string, barbeiroId: string, inicioMin: number, duracaoMin: number) {
  const diaSemana = diaDaSemanaISO(data)
  const nomeDia = DIAS_CURTOS[diaSemana]

  if (!barbearia.horarios[diaSemana]?.aberto) {
    return erro422(`A barbearia não abre neste dia da semana (${nomeDia}).`)
  }

  const barbeiro = barbeiros.find((b) => b.id === barbeiroId)
  if (!barbeiro) return null

  const janela = janelaDoDia(diaSemana, barbearia, barbeiro)
  if (!janela) return erro422(`${barbeiro.nome} não trabalha em ${nomeDia}. Escala: ${barbeiro.horario}.`)

  if (inicioMin < janela.inicioMin || inicioMin + duracaoMin > janela.fimMin) {
    return erro422(`Fora da escala de ${barbeiro.nome} (${barbeiro.horario}).`)
  }

  return null
}

/**
 * "Sem preferência": escolhe o primeiro barbeiro ativo que atende (janela) e está
 * livre no horário. Espelha AvailabilityService::barbeiroDisponivelPara do backend.
 */
function resolverBarbeiroQualquer(data: string, inicio: number, duracao: number): string | null {
  const diaSemana = diaDaSemanaISO(data)
  if (!barbearia.horarios[diaSemana]?.aberto) return null
  const fim = inicio + duracao

  for (const b of barbeiros.filter((x) => x.ativo)) {
    const janela = janelaDoDia(diaSemana, barbearia, b)
    if (!janela || inicio < janela.inicioMin || fim > janela.fimMin) continue
    const conflito = agendamentos.some(
      (a) =>
        a.barbeiroId === b.id &&
        a.data === data &&
        a.status !== 'noshow' &&
        a.status !== 'cancelado' &&
        inicio < a.inicioMin + a.duracaoMin &&
        a.inicioMin < fim,
    )
    if (!conflito) return b.id
  }
  return null
}

// --- Acompanhamento da ativação (espelha ProvisioningTimeline) ---
// Avança um estado a cada 5 s desde a primeira consulta. Token começando com
// "f" para em "assigning_service" com falha (para ver a tela de problema).
const ETAPAS_ATIVACAO = [
  { key: 'cadastro', label: 'Cadastro confirmado', description: 'Recebemos seus dados e criamos a sua conta de dono.', statuses: [] as string[] },
  { key: 'endereco', label: 'Reservando seu endereço', description: 'Criando {d} na nossa infraestrutura.', statuses: ['queued', 'creating_subdomain'] },
  { key: 'dns', label: 'Configurando o DNS', description: 'Apontando o endereço para os nossos servidores, para que ele seja encontrado na internet.', statuses: ['configuring_dns', 'verifying_dns'] },
  { key: 'sistema', label: 'Conectando ao sistema', description: 'Ligando o endereço ao painel, à agenda e à vitrine da sua barbearia.', statuses: ['assigning_service'] },
  { key: 'https', label: 'Ativando a conexão segura', description: 'Emitindo o certificado HTTPS (o cadeado do navegador). Pode levar alguns minutos.', statuses: ['waiting_tls'] },
  { key: 'pronto', label: 'Barbearia no ar', description: 'Tudo pronto para você entrar no painel e receber clientes.', statuses: ['active'] },
]
const DETALHE_ATIVACAO: Record<string, string> = {
  queued: 'Na fila — começa em instantes',
  creating_subdomain: 'Registrando o endereço',
  configuring_dns: 'Criando o registro de DNS',
  verifying_dns: 'Aguardando o DNS se propagar',
  assigning_service: 'Vinculando ao servidor',
  waiting_tls: 'Aguardando o certificado ficar válido',
}
const SEQUENCIA_ATIVACAO = ['queued', 'creating_subdomain', 'configuring_dns', 'verifying_dns', 'assigning_service', 'waiting_tls', 'waiting_tls', 'active']
const inicioAtivacao = new Map<string, number>()

function statusAtivacaoMock(token: string) {
  const inicio = inicioAtivacao.get(token) ?? Date.now()
  inicioAtivacao.set(token, inicio)
  const passo = Math.min(Math.floor((Date.now() - inicio) / 5000), SEQUENCIA_ATIVACAO.length - 1)
  const falha = token.startsWith('f') && passo >= 4
  const status = falha ? 'failed' : SEQUENCIA_ATIVACAO[passo]
  const referencia = falha ? 'assigning_service' : status
  const atual = status === 'active' ? ETAPAS_ATIVACAO.length : ETAPAS_ATIVACAO.findIndex((e) => e.statuses.includes(referencia))
  const dominio = 'navalhadeouro.awcode.com.br'
  const pronto = status === 'active'
  return {
    status,
    statusLabel: status,
    ready: pronto,
    failed: falha,
    retrying: SEQUENCIA_ATIVACAO[passo] === 'waiting_tls' && passo === 6,
    tenant: { nome: 'Navalha de Ouro', subdomain: 'navalhadeouro' },
    domain: dominio,
    steps: ETAPAS_ATIVACAO.map((e, i) => {
      const state = i < atual ? 'done' : i > atual ? 'pending' : falha ? 'failed' : 'current'
      return {
        key: e.key,
        label: e.label,
        description: e.description.replace('{d}', dominio),
        state,
        detail: state === 'current' ? (DETALHE_ATIVACAO[status] ?? null) : null,
      }
    }),
    loginUrl: pronto ? '/admin/login' : null,
    siteUrl: pronto ? '/' : null,
    startedAt: new Date(inicio).toISOString(),
    completedAt: pronto ? new Date(inicio + 35_000).toISOString() : null,
    updatedAt: new Date().toISOString(),
  }
}

export const handlers = [
  // Mensalidade da plataforma (Faturas).
  ...billingHandlers,
  // Extrato do cliente.
  ...extratoHandlers,
  ...relatoriosClientesHandlers,
  ...relatoriosPainelHandlers,
  ...despesasHandlers,
  ...notasHandlers,

  // Limite de clientes do plano (dev: sem limite).
  http.get('/api/clientes-limite', async () => HttpResponse.json({ used: clientes.length, limit: null })),

  http.get('/api/onboarding/provisioning/:token', async ({ params }) => {
    await delay()
    const token = String(params.token)
    if (token.length !== 64) return HttpResponse.json({ message: 'Não encontrado.' }, { status: 404 })
    return HttpResponse.json(statusAtivacaoMock(token))
  }),

  // --- Planos SaaS públicos (landing e cadastro) — espelha o SaasPlanSeeder ---
  http.get('/api/onboarding/plans', async () => {
    await delay()
    return HttpResponse.json([
      { id: 'saas-start', nome: 'Start', preco: '0.00', priceOnRequest: false, billingInterval: 'monthly', trialDays: 0, maxBarbers: 2, maxUsers: 3, maxClients: 300, maxWhatsappMessages: 0, features: ['agenda', 'clientes'] },
      { id: 'saas-pro', nome: 'Pro', preco: '129.90', priceOnRequest: false, billingInterval: 'monthly', trialDays: 14, maxBarbers: 8, maxUsers: 15, maxClients: 2000, maxWhatsappMessages: 2000, popular: true, features: ['agenda', 'clientes', 'online_payments', 'advanced_reports'] },
      { id: 'saas-premium', nome: 'Premium', preco: '299.90', priceOnRequest: false, billingInterval: 'monthly', trialDays: 14, maxBarbers: null, maxUsers: null, maxClients: null, maxWhatsappMessages: null, features: ['agenda', 'clientes', 'online_payments', 'custom_whatsapp', 'advanced_reports', 'multiple_locations', 'api_access'] },
    ])
  }),

  // --- Autenticação (espelha AuthController / ClienteAuthController) ---
  // No demo/mock a senha aceita é "senha1234" (mesma do backfill do backend).
  http.post('/api/auth/login', async ({ request }) => {
    await delay()
    const { email, password } = (await request.json()) as { email?: string; password?: string }
    const user = usuarios.find((u) => u.email.toLowerCase() === (email ?? '').trim().toLowerCase())
    if (!user || password !== 'senha1234') return erro422('Credenciais inválidas.')
    return HttpResponse.json({ token: `mock-admin-${user.id}`, user })
  }),

  http.post('/api/auth/cliente/login', async ({ request }) => {
    await delay()
    const { identificador, password } = (await request.json()) as { identificador?: string; password?: string }
    const idLower = (identificador ?? '').trim().toLowerCase()
    const digitos = (identificador ?? '').replace(/\D/g, '')
    const cliente = clientes.find(
      (c) =>
        (!!c.email && c.email.toLowerCase() === idLower) ||
        c.telefone === identificador ||
        (digitos !== '' && (c.telefone ?? '').replace(/\D/g, '') === digitos),
    )
    if (!cliente || password !== 'senha1234') return erro422('E-mail/telefone ou senha inválidos.')
    return HttpResponse.json({ token: `mock-cliente-${cliente.id}`, cliente })
  }),

  http.get('/api/phone-verification/config', async () => HttpResponse.json({ provider: 'whatsapp', channel: 'whatsapp' })),
  http.post('/api/phone-verification/send', async () => {
    await delay()
    return HttpResponse.json({ message: 'Código enviado por WhatsApp.' })
  }),
  http.post('/api/phone-verification/verify', async ({ request }) => {
    await delay()
    const { code } = (await request.json()) as { code?: string }
    if (code !== '123456') return erro422('Código inválido ou expirado.')
    return HttpResponse.json({ verified: true, verificationToken: 'mock-phone-verification-token' })
  }),

  http.post('/api/auth/cliente/registrar', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Cliente> & {
      password?: string
      cpf?: string
      verificationToken?: string
    }
    const nome = (body.nome ?? '').trim()
    const email = (body.email ?? '').trim().toLowerCase()
    const telefone = (body.telefone ?? '').trim()
    const cpf = (body.cpf ?? '').replace(/\D/g, '')

    if (nome.length < 3) return erro422('O nome deve ter ao menos 3 caracteres.')
    if (!/^\S+@\S+\.\S+$/.test(email)) return erro422('E-mail inválido.')
    if (cpf.length !== 11) return erro422('Informe seu CPF.')
    if ((body.password ?? '').length < 8) return erro422('A senha deve ter ao menos 8 caracteres.')
    if (body.verificationToken !== 'mock-phone-verification-token') return erro422('Confirme seu telefone antes de criar a conta.')
    if (clientes.some((c) => c.email?.toLowerCase() === email)) return erro422('Já existe uma conta com esse e-mail.')
    if (clientes.some((c) => c.telefone === telefone)) return erro422('Já existe uma conta com esse telefone.')

    const novo: Cliente = {
      id: `c${clientes.length + 1}`,
      nome,
      telefone,
      email,
      cpf,
      clienteDesde: new Date().toISOString().slice(0, 10),
      visitas: 0,
      faltas: 0,
      fidelidadeSelos: 0,
      creditos: 0,
      telefoneVerificado: true,
    }
    clientes.push(novo)
    return HttpResponse.json({ token: `mock-cliente-${novo.id}`, cliente: novo }, { status: 201 })
  }),

  // "Esqueci a senha" (cliente e painel). No demo não há e-mail real: a
  // solicitação sempre responde genérico (não revela se a conta existe) e a
  // redefinição só valida o mínimo da senha.
  http.post('/api/auth/cliente/password/forgot', async () => {
    await delay()
    return HttpResponse.json({ message: 'Se existe uma conta com esse e-mail, enviamos um link para redefinir a senha.', jaEnviado: false, reenviarEm: 120 })
  }),
  http.post('/api/auth/password/forgot', async () => {
    await delay()
    return HttpResponse.json({ message: 'Se existe uma conta com esse e-mail, enviamos um link para redefinir a senha.', jaEnviado: false, reenviarEm: 120 })
  }),
  http.post('/api/auth/cliente/password/reset', async ({ request }) => {
    await delay()
    const { password } = (await request.json()) as { password?: string }
    if ((password ?? '').length < 8) return erro422('A senha deve ter ao menos 8 caracteres.')
    return HttpResponse.json({ message: 'Senha redefinida. Você já pode entrar com a nova senha.' })
  }),
  http.post('/api/auth/password/reset', async ({ request }) => {
    await delay()
    const { password } = (await request.json()) as { password?: string }
    if ((password ?? '').length < 8) return erro422('A senha deve ter ao menos 8 caracteres.')
    return HttpResponse.json({ message: 'Senha redefinida. Você já pode entrar com a nova senha.' })
  }),

  // No mock não há Google configurado — o botão fica oculto.
  http.get('/api/auth/google/status', async () => HttpResponse.json({ ativo: false })),

  http.post('/api/auth/logout', async () => new HttpResponse(null, { status: 204 })),
  http.post('/api/auth/cliente/logout', async () => new HttpResponse(null, { status: 204 })),
  http.get('/api/auth/me', async () => HttpResponse.json(usuarios[0])),
  // Modo do painel da pessoa logada (a demo usa sempre o primeiro usuário).
  http.patch('/api/auth/me/preferencias', async ({ request }) => {
    await delay()
    const { temaPainel } = (await request.json()) as { temaPainel?: 'escuro' | 'claro' | 'automatico' }
    if (!temaPainel || !['escuro', 'claro', 'automatico'].includes(temaPainel)) return erro422('Escolha entre escuro, claro ou automático.')
    Object.assign(usuarios[0], { temaPainel })
    return HttpResponse.json(usuarios[0])
  }),
  http.get('/api/auth/cliente/me', async () => HttpResponse.json(clientes[0])),
  http.patch('/api/auth/cliente/me', async ({ request }) => {
    await delay()
    const patch = (await request.json()) as Partial<Cliente> & {
      password?: string
      senhaAtual?: string
      verificationToken?: string
    }
    if (patch.telefone && patch.telefone !== clientes[0].telefone
      && patch.verificationToken !== 'mock-phone-verification-token') {
      return erro422('Confirme este telefone antes de salvar.')
    }
    delete patch.password
    delete patch.senhaAtual
    delete patch.verificationToken
    if (patch.telefone) patch.telefoneVerificado = true
    clientes[0] = { ...clientes[0], ...patch }
    return HttpResponse.json(clientes[0])
  }),

  // Dashboard e comissões (dev): números de exemplo calculados dos dados em memória.
  http.get('/api/dashboard', () => {
    const hoje = new Date().toISOString().slice(0, 10)
    const serie = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10)
      return { data: d, avulso: 600 + ((i * 137) % 500), assinaturas: i % 7 === 0 ? 400 : 0 }
    })
    return HttpResponse.json({
      kpis: {
        faturamentoMes: 18450, faturamentoMesAnterior: 16900, mrr: 4280, assinantesAtivos: assinantes.length, novosAssinantesMes: 2,
        agendamentosHoje: agendamentos.filter((a) => a.data === hoje && a.status !== 'cancelado').length, concluidosHoje: 0,
        ocupacaoHoje: 68.5, taxaNoShow30d: 4.2, taxaNoShowAnterior: 5.3, ticketMedio: 74,
      },
      serie,
      topServicos: servicos.slice(0, 4).map((s, i) => ({ nome: s.nome, qtd: 40 - i * 8 })),
      alertas: [],
    })
  }),
  http.get('/api/comissoes', () => {
    const hoje = new Date()
    const de = new Date(hoje.getFullYear(), hoje.getMonth(), 1).toISOString().slice(0, 10)
    return HttpResponse.json({
      periodo: { de, ate: hoje.toISOString().slice(0, 10) },
      barbeiros: barbeiros.filter((b) => b.ativo).map((b, i) => ({
        barbeiroId: b.id, nome: b.nome, atendimentos: 20 - i * 3, avulso: 1500 - i * 200, assinatura: 400, percentual: 45, total: (1900 - i * 200) * 0.45,
      })),
    })
  }),

  http.get('/api/barbearia', async () => {
    await delay()
    return HttpResponse.json(barbearia)
  }),

  http.patch('/api/barbearia', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<typeof barbearia>
    if (body.horarios) {
      if (body.horarios.length !== 7) return erro422('Os horários devem cobrir os 7 dias da semana.')
      if (body.horarios.some((h) => h.fimMin <= h.inicioMin)) {
        return erro422('O fechamento deve ser depois da abertura.')
      }
      barbearia.horarios = body.horarios.map((h) => ({ ...h }))
    }
    // Endereço em partes: a demo monta a linha como o backend.
    if ('enderecoDetalhado' in body) {
      const e = body.enderecoDetalhado
      body.endereco = e
        ? `${e.logradouro}, ${e.numero}${e.complemento ? ` - ${e.complemento}` : ''} - ${e.bairro}, ${e.cidade} - ${e.uf}, ${e.cep}`
        : null
    }
    // Endereço em outro lugar sem ponto novo: o ponto marcado deixa de valer (como no backend).
    if ('enderecoDetalhado' in body && !('localizacao' in body) && body.endereco !== barbearia.endereco) body.localizacao = null
    Object.assign(barbearia, { ...body, horarios: barbearia.horarios })
    return HttpResponse.json(barbearia)
  }),

  // CEP (no backend real, o ViaCEP é consultado pelo servidor).
  http.get('/api/cep/:cep', async ({ params }) => {
    await delay()
    const cep = String(params.cep)
    if (!/^\d{8}$/.test(cep)) return HttpResponse.json({ message: 'CEP inválido. Use os 8 números do CEP.', code: 'invalid' }, { status: 422 })
    if (cep.startsWith('9')) {
      return HttpResponse.json({ message: 'CEP não encontrado. Confira o número ou preencha o endereço manualmente.', code: 'not_found' }, { status: 404 })
    }
    return HttpResponse.json({ cep: `${cep.slice(0, 5)}-${cep.slice(5)}`, logradouro: 'Rua de Demonstração', bairro: 'Centro', cidade: 'São Paulo', uf: 'SP' })
  }),

  // Prontidão do tenant — derivada do estado atual dos dados (Fase I).
  http.get('/api/tenant/readiness', async () => {
    await delay()
    const hasService = servicos.some((s) => s.ativo)
    const hasBarber = barbeiros.some((b) => b.ativo)
    const schedule = barbearia.horarios.some((h) => h.aberto)
    const whatsappReady = whatsappSettings.mode === 'platform' ? true : whatsappSettings.account?.status === 'active'
    const paymentReady = !paymentSettings.onlinePaymentEnabled ? true : paymentSettings.hasActiveAccount
    const bookingReady = hasService && hasBarber && schedule
    return HttpResponse.json({
      checks: {
        profile_configured: !!(barbearia.nome && barbearia.whatsapp),
        has_active_service: hasService,
        has_active_barber: hasBarber,
        schedule_configured: schedule,
        whatsapp_ready: whatsappReady,
        payment_ready: paymentReady,
        booking_ready: bookingReady,
      },
      bookingReady,
      completed: bookingReady,
    })
  }),

  // Regras de agendamento.
  // Fidelidade — liga/desliga o cartão e define a meta (espelha o backend).
  // Proteção contra faltas (dev): em memória.
  http.get('/api/configuracoes/protecao', () => HttpResponse.json(protecaoFaltas)),
  http.patch('/api/configuracoes/protecao', async ({ request }) => {
    Object.assign(protecaoFaltas, (await request.json()) as Partial<typeof protecaoFaltas>)
    return HttpResponse.json(protecaoFaltas)
  }),
  // Importação de planilha (dev): só confere nome e telefone repetido.
  http.post('/api/clientes/importar', async ({ request }) => {
    const { simular, linhas } = (await request.json()) as { simular?: boolean; linhas: { linha: number; nome: string; telefone: string; email?: string }[] }
    const digitos = (t?: string | null) => (t ?? '').replace(/\D/g, '').slice(-11)
    const usados = new Set(clientes.map((c) => digitos(c.telefone)))
    const ignorados: { linha: number; nome: string | null; motivo: string }[] = []
    let criados = 0
    for (const l of linhas) {
      const d = digitos(l.telefone)
      if (!l.nome?.trim() || d.length < 10) ignorados.push({ linha: l.linha, nome: l.nome || null, motivo: 'Nome ou telefone inválido.' })
      else if (usados.has(d)) ignorados.push({ linha: l.linha, nome: l.nome, motivo: 'Telefone já cadastrado.' })
      else {
        usados.add(d)
        criados++
        if (!simular) {
          clientes.push({
            id: `imp${clientes.length + 1}`, nome: l.nome.trim(), telefone: l.telefone, email: l.email,
            clienteDesde: new Date().toISOString().slice(0, 10), visitas: 0, faltas: 0, fidelidadeSelos: 0, creditos: 0,
          })
        }
      }
    }
    return HttpResponse.json({ simulado: !!simular, criados, ignorados, limite: null })
  }),

  http.patch('/api/clientes/:id/bloqueio', async ({ params, request }) => {
    const idx = clientes.findIndex((c) => c.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const { bloqueado, motivo } = (await request.json()) as { bloqueado: boolean; motivo?: string }
    clientes[idx] = {
      ...clientes[idx],
      bloqueado,
      bloqueadoEm: bloqueado ? new Date().toISOString() : undefined,
      bloqueioMotivo: bloqueado ? motivo || 'Bloqueado pela barbearia.' : undefined,
    }
    return HttpResponse.json(clientes[idx])
  }),

  // Aparência do site: galeria de temas (demo com o recurso liberado).
  http.get('/api/configuracoes/aparencia', async () => {
    await delay()
    return HttpResponse.json(galeriaDemo())
  }),
  http.post('/api/configuracoes/aparencia/temas', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Omit<TemaDemo, 'id'>
    if (temasDemo.length >= 2) return erro422('Você já tem 2 temas personalizados. Exclua um para criar outro.')
    const tema = { ...body, id: `tema-${Date.now()}` }
    temasDemo.push(tema)
    return HttpResponse.json({ ...galeriaDemo(), criadoId: tema.id }, { status: 201 })
  }),
  http.patch('/api/configuracoes/aparencia/temas/:id', async ({ params, request }) => {
    await delay()
    const tema = temasDemo.find((t) => t.id === params.id)
    if (!tema) return HttpResponse.json({ message: 'Tema não encontrado.' }, { status: 404 })
    Object.assign(tema, (await request.json()) as Partial<TemaDemo>)
    return HttpResponse.json(galeriaDemo())
  }),
  http.delete('/api/configuracoes/aparencia/temas/:id', async ({ params }) => {
    await delay()
    temasDemo.splice(temasDemo.findIndex((t) => t.id === params.id), 1)
    if (temaAtivoDemo === params.id) aplicarTemaDemo('padrao')
    return new HttpResponse(null, { status: 204 })
  }),
  http.patch('/api/configuracoes/aparencia/padrao', async ({ request }) => {
    await delay()
    modoPadraoDemo = ((await request.json()) as { tema: TemaDemo['tema'] }).tema
    return HttpResponse.json(galeriaDemo())
  }),
  http.post('/api/configuracoes/aparencia/aplicar', async ({ request }) => {
    await delay()
    aplicarTemaDemo(((await request.json()) as { temaId: string }).temaId)
    return HttpResponse.json(galeriaDemo())
  }),

  http.get('/api/configuracoes/fidelidade', async () => {
    await delay()
    return HttpResponse.json(barbearia.fidelidade)
  }),
  http.patch('/api/configuracoes/fidelidade', async ({ request }) => {
    await delay()
    barbearia.fidelidade = { ...barbearia.fidelidade!, ...((await request.json()) as Partial<NonNullable<typeof barbearia.fidelidade>>) }
    return HttpResponse.json(barbearia.fidelidade)
  }),

  http.get('/api/configuracoes/agendamento', async () => {
    await delay()
    return HttpResponse.json(appointmentSettings)
  }),
  http.patch('/api/configuracoes/agendamento', async ({ request }) => {
    await delay()
    Object.assign(appointmentSettings, (await request.json()) as Partial<typeof appointmentSettings>)
    return HttpResponse.json(appointmentSettings)
  }),

  // Pagamento online — só liga com conta ativa (espelha o backend).
  http.get('/api/configuracoes/pagamento', async () => {
    await delay()
    return HttpResponse.json(paymentSettings)
  }),
  http.patch('/api/configuracoes/pagamento', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<typeof paymentSettings>
    if (body.onlinePaymentEnabled === true && !paymentSettings.hasActiveAccount) {
      return erro422('Conecte uma conta de recebimento ativa antes de habilitar pagamento online.')
    }
    Object.assign(paymentSettings, body)
    return HttpResponse.json(paymentSettings)
  }),

  // Conta Asaas do dono: a demo aceita qualquer chave com cara de chave.
  http.post('/api/configuracoes/pagamento/conta', async ({ request }) => {
    await delay()
    const { apiKey } = (await request.json()) as { apiKey?: string }
    if (!apiKey || apiKey.trim().length < 20) {
      return erro422('Esta chave está incompleta. Copie a chave inteira no Asaas.')
    }
    paymentSettings.hasActiveAccount = true
    paymentSettings.account = {
      provider: 'asaas', name: 'Conta Asaas (demo)', email: null, environment: 'sandbox',
      pix: true, cartao: false, webhook: true, connectedAt: new Date().toISOString(),
    }
    return HttpResponse.json(paymentSettings)
  }),
  http.patch('/api/configuracoes/pagamento/conta', async ({ request }) => {
    await delay()
    const body = (await request.json()) as { pix?: boolean; cartao?: boolean }
    if (!paymentSettings.account) return erro422('Conecte sua conta Asaas primeiro.')
    Object.assign(paymentSettings.account, body)
    return HttpResponse.json(paymentSettings)
  }),

  // WhatsApp — troca de modo guardada por feature + conta ativa.
  http.get('/api/configuracoes/whatsapp', async () => {
    await delay()
    return HttpResponse.json(whatsappSettings)
  }),
  http.patch('/api/configuracoes/whatsapp', async ({ request }) => {
    await delay()
    const body = (await request.json()) as { mode: 'platform' | 'tenant' }
    if (body.mode === 'tenant') {
      if (!whatsappSettings.canUseCustom) return erro422('Seu plano não inclui WhatsApp próprio.')
      if (whatsappSettings.account?.status !== 'active') {
        return erro422('Conecte uma conta WhatsApp ativa antes de usar número próprio.')
      }
    }
    whatsappSettings.mode = body.mode
    return HttpResponse.json(whatsappSettings)
  }),

  http.get('/api/barbeiros', async ({ request }) => {
    await delay()
    // Mesma regra do BarbeiroController: só ativos, salvo pedido explícito.
    const incluirInativos = new URL(request.url).searchParams.get('incluirInativos')
    return HttpResponse.json(incluirInativos ? barbeiros : barbeiros.filter((b) => b.ativo))
  }),

  http.post('/api/barbeiros', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Barbeiro>
    const erro = validarBarbeiro(body)
    if (erro) return erro

    const dias = [...new Set(body.diasTrabalho ?? [])].sort((a, b) => a - b)
    const novo: Barbeiro = {
      id: `b${barbeiros.length + 1}`,
      nome: (body.nome ?? '').trim(),
      iniciais: iniciaisDe(body),
      cor: body.cor ?? '#C9A227',
      especialidades: (body.especialidades ?? '').trim(),
      diasTrabalho: dias,
      inicioMin: body.inicioMin ?? 540,
      fimMin: body.fimMin ?? 1140,
      // Derivado, nunca vindo do cliente — igual ao backend.
      horario: rotuloEscala(dias, body.inicioMin ?? 540, body.fimMin ?? 1140),
      ativo: body.ativo ?? true,
      // Igual ao backend: começa com 5 estrelas até a 1ª avaliação.
      notaMedia: 5,
      avaliacoes: 0,
    }
    barbeiros.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/barbeiros/:id', async ({ params, request }) => {
    await delay()
    const idx = barbeiros.findIndex((b) => b.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })

    const body = (await request.json()) as Partial<Barbeiro>
    const erro = validarBarbeiro(body)
    if (erro) return erro

    // Espelha o bloqueio do backend: não desativa quem tem agenda em aberto.
    if (body.ativo === false && barbeiros[idx].ativo) {
      const hoje = new Date().toISOString().slice(0, 10)
      const pendentes = agendamentos.filter(
        (a) =>
          a.barbeiroId === params.id &&
          a.data >= hoje &&
          ['agendado', 'confirmado', 'andamento'].includes(a.status),
      ).length
      if (pendentes > 0) {
        return erro422(
          `${barbeiros[idx].nome} tem ${pendentes} atendimento(s) em aberto na agenda — remarque ou cancele antes de desativar.`,
        )
      }
    }

    const diasEditados = [...new Set(body.diasTrabalho ?? barbeiros[idx].diasTrabalho)].sort((a, b) => a - b)
    const inicio = body.inicioMin ?? barbeiros[idx].inicioMin
    const fim = body.fimMin ?? barbeiros[idx].fimMin

    barbeiros[idx] = {
      ...barbeiros[idx],
      nome: (body.nome ?? barbeiros[idx].nome).trim(),
      iniciais: iniciaisDe(body),
      cor: body.cor ?? barbeiros[idx].cor,
      especialidades: (body.especialidades ?? barbeiros[idx].especialidades).trim(),
      diasTrabalho: diasEditados,
      inicioMin: inicio,
      fimMin: fim,
      horario: rotuloEscala(diasEditados, inicio, fim),
      ativo: body.ativo ?? true,
    }
    return HttpResponse.json(barbeiros[idx])
  }),

  // Demo: sem histórico real — a home cai na ordem do catálogo.
  http.get('/api/servicos/mais-usados', () => HttpResponse.json({ ids: [] })),
  http.get('/api/servicos', async () => {
    await delay()
    return HttpResponse.json(servicos)
  }),

  http.post('/api/servicos', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Servico>
    const erro = validarServico(body, { criando: true })
    if (erro) return erro
    const novo: Servico = {
      id: `s${servicos.length + 1}`,
      nome: body.nome ?? '',
      duracaoMin: body.duracaoMin ?? 30,
      preco: body.preco ?? 0,
      comissaoPct: body.comissaoPct ?? 40,
      tipo: body.tipo ?? 'servico',
      ativo: body.ativo ?? true,
      cobrePorAssinatura: body.cobrePorAssinatura ?? false,
    }
    servicos.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/servicos/:id', async ({ params, request }) => {
    await delay()
    const idx = servicos.findIndex((s) => s.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Servico>
    // Edição parcial: só valida o que veio (o switch do card manda só `ativo`).
    const erro = validarServico(patch)
    if (erro) return erro
    servicos[idx] = { ...servicos[idx], ...patch }
    return HttpResponse.json(servicos[idx])
  }),

  // Exclusão lógica (espelha o backend): some da lista; recusa se estiver em plano.
  http.delete('/api/servicos/:id', async ({ params }) => {
    await delay()
    const idx = servicos.findIndex((s) => s.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const emPlanos = planos.filter((p) => p.servicosIncluidos.some((i) => i.servicoId === params.id)).map((p) => p.nome)
    if (emPlanos.length > 0) {
      const message = `Este serviço faz parte do(s) plano(s) ${emPlanos.join(', ')}. Remova-o dos planos antes de excluir.`
      return HttpResponse.json({ message, errors: { servico: [message] } }, { status: 422 })
    }
    servicos.splice(idx, 1)
    return new HttpResponse(null, { status: 204 })
  }),

  http.get('/api/clientes', async () => {
    await delay()
    return HttpResponse.json(clientes)
  }),

  // Lista de espera (dev): guarda em memória, sem aviso por e-mail.
  http.get('/api/lista-espera', ({ request }) => {
    const data = new URL(request.url).searchParams.get('data')
    return HttpResponse.json(listaEspera.filter((p) => ['aguardando', 'avisado'].includes(p.status) && (!data || p.data === data)))
  }),

  http.post('/api/lista-espera', async ({ request }) => {
    const body = (await request.json()) as Record<string, string | null>
    const cliente = clientes.find((c) => c.id === body.clienteId) ?? clientes[0]
    const servico = servicos.find((sv) => sv.id === body.servicoId)
    const barbeiro = barbeiros.find((b) => b.id === body.barbeiroId)
    const novo = {
      id: `w${listaEspera.length + 1}`, clienteId: cliente?.id ?? '', clienteNome: cliente?.nome ?? null,
      clienteTelefone: cliente?.telefone ?? null, servicoId: servico?.id ?? null, servicoNome: servico?.nome ?? null,
      duracaoMin: servico?.duracaoMin ?? null, barbeiroId: barbeiro?.id ?? null, barbeiroNome: barbeiro?.nome ?? null,
      data: body.data ?? '', periodo: (body.periodo ?? 'qualquer') as PeriodoEspera, observacao: body.observacao ?? null,
      status: 'aguardando' as StatusEspera, avisadoEm: null, criadoEm: new Date().toISOString(),
    }
    listaEspera.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/lista-espera/:id', async ({ params, request }) => {
    const item = listaEspera.find((p) => p.id === params.id)
    if (!item) return new HttpResponse(null, { status: 404 })
    item.status = ((await request.json()) as { status: StatusEspera }).status
    return HttpResponse.json(item)
  }),

  http.delete('/api/lista-espera/:id', ({ params }) => {
    const item = listaEspera.find((p) => p.id === params.id)
    if (item) item.status = 'cancelado'
    return new HttpResponse(null, { status: 204 })
  }),

  // Fotos (demo): a foto enviada (data URL já reduzida) fica na memória e vale como fotoUrl.
  http.post('/api/clientes/:id/foto', async ({ params, request }) => {
    const { imagem } = (await request.json()) as { imagem: string }
    const cliente = clientes.find((c) => c.id === params.id)
    if (!cliente) return new HttpResponse(null, { status: 404 })
    Object.assign(cliente, { fotoUrl: imagem, fotoPropria: true })
    return HttpResponse.json({ fotoUrl: imagem, fotoPropria: true })
  }),
  http.delete('/api/clientes/:id/foto', ({ params }) => {
    const cliente = clientes.find((c) => c.id === params.id)
    if (cliente) Object.assign(cliente, { fotoUrl: null, fotoPropria: false })
    return HttpResponse.json({ fotoUrl: null, fotoPropria: false })
  }),
  http.post('/api/barbeiros/:id/foto', async ({ params, request }) => {
    const { imagem } = (await request.json()) as { imagem: string }
    const barbeiro = barbeiros.find((b) => b.id === params.id)
    if (!barbeiro) return new HttpResponse(null, { status: 404 })
    Object.assign(barbeiro, { fotoUrl: imagem, fotoPropria: true })
    return HttpResponse.json({ fotoUrl: imagem, fotoPropria: true })
  }),
  http.delete('/api/barbeiros/:id/foto', ({ params }) => {
    const barbeiro = barbeiros.find((b) => b.id === params.id)
    if (barbeiro) Object.assign(barbeiro, { fotoUrl: null, fotoPropria: false })
    return HttpResponse.json({ fotoUrl: null, fotoPropria: false })
  }),

  http.get('/api/clientes/:id', async ({ params }) => {
    await delay()
    const cliente = clientes.find((c) => c.id === params.id)
    if (!cliente) return new HttpResponse(null, { status: 404 })
    return HttpResponse.json(cliente)
  }),

  http.patch('/api/clientes/:id', async ({ params, request }) => {
    await delay()
    const idx = clientes.findIndex((c) => c.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Cliente>
    clientes[idx] = { ...clientes[idx], ...patch }
    return HttpResponse.json(clientes[idx])
  }),

  // Ajuste manual de créditos (dono/gerente): histórico só em memória na demo.
  http.get('/api/clientes/:id/creditos', async ({ params }) => {
    await delay()
    return HttpResponse.json(ajustesDeCreditoDemo.filter((a) => a.clienteId === params.id).map(({ clienteId: _c, ...a }) => a))
  }),
  http.post('/api/clientes/:id/creditos', async ({ params, request }) => {
    await delay()
    const idx = clientes.findIndex((c) => c.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const body = (await request.json()) as { operacao: 'adicionar' | 'remover'; valor: number; motivo: string }
    const depois = Math.round((clientes[idx].creditos + (body.operacao === 'adicionar' ? body.valor : -body.valor)) * 100) / 100
    if (depois < 0) return erro422('O saldo não pode ficar negativo.')
    clientes[idx] = { ...clientes[idx], creditos: depois }
    ajustesDeCreditoDemo.unshift({ clienteId: String(params.id), operacao: body.operacao, valor: body.valor, saldo: depois, motivo: body.motivo, por: 'Demo', em: new Date().toISOString() })
    return HttpResponse.json(clientes[idx])
  }),

  http.post('/api/clientes', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Cliente>
    const nome = (body.nome ?? '').trim()
    const telefone = (body.telefone ?? '').trim()

    // Mesmas regras do backend (mantém mock e API real em paridade).
    const erro = (message: string) => HttpResponse.json({ message, errors: {} }, { status: 422 })
    if (nome.length < 3) return erro('O nome deve ter ao menos 3 caracteres.')
    if (telefone.replace(/\D/g, '').length < 10) return erro('Informe um telefone válido (com DDD).')
    if (clientes.some((c) => c.telefone === telefone)) return erro('Já existe um cliente com esse telefone.')

    const novo: Cliente = {
      id: `c${clientes.length + 1}`,
      nome,
      telefone,
      email: body.email,
      clienteDesde: new Date().toISOString().slice(0, 10),
      visitas: 0,
      faltas: 0,
      fidelidadeSelos: 0,
      creditos: 0,
    }
    clientes.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.get('/api/agendamentos', async ({ request }) => {
    await delay()
    const url = new URL(request.url)
    const data = url.searchParams.get('data')
    const clienteId = url.searchParams.get('clienteId')
    const de = url.searchParams.get('de')
    const ate = url.searchParams.get('ate')
    let result = agendamentos
    if (data) result = result.filter((a) => a.data === data)
    if (de && ate) result = result.filter((a) => a.data >= de && a.data <= ate)
    if (clienteId) result = result.filter((a) => a.clienteId === clienteId)
    return HttpResponse.json(result)
  }),

  http.post('/api/agendamentos', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Agendamento>

    const inicio = body.inicioMin ?? 540
    const duracao = body.duracaoMin ?? 45
    const fim = inicio + duracao

    if (dataNoPassado(body.data)) return erro422('Não é possível agendar em uma data que já passou.')
    if (horarioDeHojeJaPassou(body.data, body.inicioMin)) {
      return erro422('Esse horário de hoje já passou. Escolha um horário mais tarde.')
    }

    // "Sem preferência": o backend escolhe um barbeiro disponível — nunca um fixo.
    if (body.barbeiroId === 'any') {
      const escolhido = resolverBarbeiroQualquer(body.data ?? new Date().toISOString().slice(0, 10), inicio, duracao)
      if (!escolhido) {
        return HttpResponse.json(
          {
            message: 'Nenhum profissional disponível nesse horário.',
            errors: { inicioMin: ['Nenhum profissional disponível nesse horário.'] },
          },
          { status: 422 },
        )
      }
      body.barbeiroId = escolhido
    }

    const foraDoExpediente = validarExpediente(
      body.data ?? new Date().toISOString().slice(0, 10),
      body.barbeiroId ?? '',
      inicio,
      duracao,
    )
    if (foraDoExpediente) return foraDoExpediente

    // Espelha a regra do backend: recusa horário que sobrepõe outro do mesmo
    // barbeiro no dia (exceto no-show e cancelado, que liberam a vaga).
    // Mantém mock e API real em paridade.
    const conflito = agendamentos.some(
      (a) =>
        a.barbeiroId === body.barbeiroId &&
        a.data === body.data &&
        a.status !== 'noshow' &&
        a.status !== 'cancelado' &&
        inicio < a.inicioMin + a.duracaoMin &&
        a.inicioMin < fim,
    )
    if (conflito) {
      return HttpResponse.json(
        {
          message: 'Este horário conflita com outro agendamento do barbeiro.',
          errors: { inicioMin: ['Este horário conflita com outro agendamento do barbeiro.'] },
        },
        { status: 422 },
      )
    }

    const novo: Agendamento = {
      id: `ag${agendamentos.length + 1}`,
      clienteId: body.clienteId ?? '',
      clienteNome: body.clienteNome ?? '',
      servicoId: body.servicoId ?? '',
      servicoNome: body.servicoNome ?? '',
      barbeiroId: body.barbeiroId ?? '',
      data: body.data ?? new Date().toISOString().slice(0, 10),
      inicioMin: body.inicioMin ?? 540,
      duracaoMin: body.duracaoMin ?? 45,
      status: body.status ?? 'agendado',
      pago: body.pago ?? false,
      assinante: body.assinante ?? false,
      observacoes: body.observacoes,
      formaPagamento: body.formaPagamento,
    }
    agendamentos.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/agendamentos/:id', async ({ params, request }) => {
    await delay()
    const idx = agendamentos.findIndex((a) => a.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Agendamento>
    // Remarcar para uma data passada é recusado, igual ao backend; editar
    // horário/status sem mexer na data segue liberado.
    if (patch.data && dataNoPassado(patch.data)) {
      return erro422('Não é possível agendar em uma data que já passou.')
    }
    if (patch.data || patch.inicioMin != null) {
      const dataFinal = patch.data ?? agendamentos[idx].data
      const inicioFinal = patch.inicioMin ?? agendamentos[idx].inicioMin
      if (horarioDeHojeJaPassou(dataFinal, inicioFinal)) {
        return erro422('Esse horário de hoje já passou. Escolha um horário mais tarde.')
      }
    }
    agendamentos[idx] = { ...agendamentos[idx], ...patch }
    return HttpResponse.json(agendamentos[idx])
  }),

  http.delete('/api/agendamentos/:id', async ({ params }) => {
    await delay()
    const idx = agendamentos.findIndex((a) => a.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    agendamentos.splice(idx, 1)
    return new HttpResponse(null, { status: 204 })
  }),

  // Modo demo não tem carteira/cobrança de cartão mockadas: o cartão fica
  // indisponível (o PIX tem atalho de demonstração próprio na PixPage).
  http.get('/api/pagamentos/metodos', async ({ request }) => {
    await delay()
    const servicoId = new URL(request.url).searchParams.get('servicoId')
    const servico = servicos.find((s) => s.id === servicoId)
    return HttpResponse.json({ pix: true, cartao: false, ...(servicoId ? { valor: servico?.preco ?? null } : {}) })
  }),

  http.get('/api/planos', async () => {
    await delay()
    return HttpResponse.json(planos)
  }),

  http.post('/api/planos', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<PlanoAssinatura>
    const novo: PlanoAssinatura = {
      id: `p${planos.length + 1}`,
      nome: body.nome ?? '',
      precoMensal: body.precoMensal ?? 0,
      ciclo: body.ciclo ?? 'mensal',
      servicosIncluidos: body.servicosIncluidos ?? [],
      beneficiosExtras: body.beneficiosExtras,
      assinantesAtivos: 0,
      ativo: body.ativo ?? true,
    }
    planos.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/planos/:id', async ({ params, request }) => {
    await delay()
    const idx = planos.findIndex((p) => p.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<PlanoAssinatura>
    planos[idx] = { ...planos[idx], ...patch }
    return HttpResponse.json(planos[idx])
  }),

  // Exclusão lógica (espelha o backend): recusa com assinantes ativos.
  http.delete('/api/planos/:id', async ({ params }) => {
    await delay()
    const idx = planos.findIndex((p) => p.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const ativos = assinantes.filter((a) => a.planoId === params.id && a.status !== 'cancelado').length
    if (ativos > 0) {
      const message = `Este plano tem ${ativos} assinante(s) ativo(s). Desative o plano para parar novas assinaturas e exclua quando não houver mais assinantes.`
      return HttpResponse.json({ message, errors: { plano: [message] } }, { status: 422 })
    }
    planos.splice(idx, 1)
    return new HttpResponse(null, { status: 204 })
  }),

  http.get('/api/assinantes', async () => {
    await delay()
    return HttpResponse.json(assinantes)
  }),

  http.get('/api/assinatura/beneficio', async ({ request }) => {
    await delay()
    const url = new URL(request.url)
    const servicoId = url.searchParams.get('servicoId')
    const assinatura = assinantes.find((item) => item.clienteId === 'c1' && item.status === 'ativo')
    const plano = planos.find((item) => item.id === assinatura?.planoId)
    const item = plano?.servicosIncluidos.find((incluido) =>
      incluido.servicoId === servicoId
      || (servicoId === 's1' && incluido.servicoNome.includes('Clássico ou Degradê')),
    )
    const limit = item?.quantidade === 'ilimitado' ? null : (item?.quantidade ?? null)
    const used = item ? 2 : 0
    const remaining = limit === null ? null : Math.max(0, limit - used)
    const result: MembershipBenefit = {
      isSubscriber: !!assinatura,
      subscriptionId: assinatura?.id ?? null,
      subscriptionStatus: assinatura?.status ?? null,
      planId: assinatura?.planoId ?? null,
      planName: assinatura?.planoNome ?? null,
      serviceCovered: !!item,
      canUse: !!item && (remaining === null || remaining > 0),
      unlimited: !!item && limit === null,
      limit,
      used,
      remaining,
      cycleStartsAt: null,
      cycleEndsAt: null,
      message: item ? null : `Este serviço não está incluído no ${assinatura?.planoNome ?? 'plano'}.`,
      origem: assinatura ? 'local' : null,
      redeOrigemNome: null,
    }
    return HttpResponse.json(result)
  }),

  http.get('/api/avaliacoes/destaques', async () => {
    await delay()
    return HttpResponse.json(
      [...avaliacoes]
        .reverse()
        .filter((a) => a.estrelas === 5 && !!a.comentario)
        .slice(0, 5)
        .map((a) => ({
          id: a.id,
          nome: clientes.find((c) => c.id === a.clienteId)?.nome ?? 'Cliente',
          estrelas: a.estrelas,
          comentario: a.comentario,
        })),
    )
  }),

  http.get('/api/avaliacoes', async ({ request }) => {
    await delay()
    const clienteId = request.headers.get('Authorization')?.replace(/^Bearer mock-cliente-/, '')
    if (!clienteId || !clientes.some((c) => c.id === clienteId)) return new HttpResponse(null, { status: 401 })
    return HttpResponse.json(
      avaliacoes
        .filter((a) => a.clienteId === clienteId)
        .map((a) => ({
          id: a.id,
          agendamentoId: a.agendamentoId,
          barbeiroId: a.barbeiroId,
          estrelas: a.estrelas,
          comentario: a.comentario,
        })),
    )
  }),

  http.post('/api/avaliacoes', async ({ request }) => {
    await delay()
    const clienteId = request.headers.get('Authorization')?.replace(/^Bearer mock-cliente-/, '')
    if (!clienteId || !clientes.some((c) => c.id === clienteId)) return new HttpResponse(null, { status: 401 })
    const body = (await request.json()) as {
      agendamentoId?: string
      estrelas?: number
      comentario?: string
    }
    const ag = agendamentos.find((a) => a.id === body.agendamentoId)
    if (!ag || ag.clienteId !== clienteId) return erro422('Atendimento não encontrado para este cliente.')
    if (ag.status !== 'concluido') return erro422('Só é possível avaliar um atendimento concluído.')
    if (avaliacoes.some((a) => a.agendamentoId === ag.id)) return erro422('Este atendimento já foi avaliado.')

    const nova = {
      id: `av${avaliacoes.length + 1}`,
      clienteId,
      agendamentoId: ag.id,
      barbeiroId: ag.barbeiroId,
      estrelas: body.estrelas ?? 5,
      comentario: body.comentario,
    }
    avaliacoes.push(nova)

    // Média corrida da reputação do barbeiro (mesma regra do backend).
    const b = barbeiros.find((x) => x.id === ag.barbeiroId)
    if (b) {
      const total = b.avaliacoes + 1
      b.notaMedia = Math.round((((b.notaMedia * b.avaliacoes) + nova.estrelas) / total) * 10) / 10
      b.avaliacoes = total
    }

    return HttpResponse.json({ id: nova.id }, { status: 201 })
  }),

  http.patch('/api/assinantes/:id', async ({ params, request }) => {
    await delay()
    const idx = assinantes.findIndex((a) => a.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<(typeof assinantes)[number]>
    assinantes[idx] = { ...assinantes[idx], ...patch }
    return HttpResponse.json(assinantes[idx])
  }),

  http.get('/api/produtos', async () => {
    await delay()
    return HttpResponse.json(produtos)
  }),

  http.post('/api/produtos', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Produto>
    const novo: Produto = {
      id: `p${Date.now()}`,
      nome: body.nome ?? 'Produto',
      categoria: body.categoria ?? 'revenda',
      quantidade: body.quantidade ?? 0,
      minimo: body.minimo ?? 0,
      custo: body.custo ?? 0,
      venda: body.venda ?? undefined,
    }
    produtos.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/produtos/:id', async ({ params, request }) => {
    await delay()
    const idx = produtos.findIndex((p) => p.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Produto>
    produtos[idx] = { ...produtos[idx], ...patch }
    return HttpResponse.json(produtos[idx])
  }),

  http.delete('/api/produtos/:id', async ({ params }) => {
    await delay()
    const idx = produtos.findIndex((p) => p.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    produtos.splice(idx, 1)
    return new HttpResponse(null, { status: 204 })
  }),

  // Busca do topo do painel (espelha o BuscaController: poucos de cada grupo).
  http.get('/api/busca', async ({ request }) => {
    await delay()
    const termo = (new URL(request.url).searchParams.get('q') ?? '').trim()
    const vazio = { termo, clientes: [], agendamentos: [], comandas: [] }
    if (termo.length < 2) return HttpResponse.json(vazio)
    const sem = (t: string | null | undefined) =>
      (t ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
    const q = sem(termo)
    const digitos = termo.replace(/\D/g, '')
    const hoje = new Date().toISOString().slice(0, 10)
    const nomeDoBarbeiro = (id?: string | null) => barbeiros.find((b) => b.id === id)?.nome ?? null
    const achados = agendamentos
      .filter((a) => sem(a.clienteNome).includes(q) || sem(a.servicoNome).includes(q))
      .sort((x, y) => {
        const fx = x.data >= hoje
        const fy = y.data >= hoje
        if (fx !== fy) return fx ? -1 : 1
        const ordem = x.data === y.data ? x.inicioMin - y.inicioMin : x.data < y.data ? -1 : 1
        return fx ? ordem : -ordem
      })
    return HttpResponse.json({
      ...vazio,
      clientes: clientes
        .filter(
          (c) =>
            sem(c.nome).includes(q) || sem(c.email).includes(q) || (digitos.length >= 4 && (c.telefone ?? '').replace(/\D/g, '').includes(digitos)),
        )
        .slice(0, 5)
        .map((c) => ({ id: c.id, nome: c.nome, telefone: c.telefone ?? null, email: c.email ?? null, bloqueado: !!c.bloqueadoEm })),
      agendamentos: achados.slice(0, 5).map((a) => ({
        id: a.id,
        data: a.data,
        inicioMin: a.inicioMin,
        clienteNome: a.clienteNome,
        servicoNome: a.servicoNome,
        barbeiroNome: nomeDoBarbeiro(a.barbeiroId),
        status: a.status,
      })),
      comandas: comandas
        .filter((c) => sem(c.clienteNome).includes(q) || (digitos !== '' && c.numero.replace(/\D/g, '').replace(/^0+/, '') === digitos.replace(/^0+/, '')))
        .sort((x, y) => (x.status === y.status ? 0 : x.status === 'aberta' ? -1 : 1))
        .slice(0, 5)
        .map((c) => ({
          id: c.id,
          numero: c.numero,
          clienteId: c.clienteId ?? null,
          clienteNome: c.clienteNome,
          barbeiroNome: c.barbeiroNome ?? null,
          status: c.status,
          fechadaEm: null,
        })),
    })
  }),

  // Unidades da rede: o modo demo é uma barbearia independente (sem rede).
  http.get('/api/rede/unidades', async () => {
    await delay()
    return HttpResponse.json({ rede: null, unidades: [] })
  }),

  // Plano em várias unidades (Fase 7): o demo é independente, então nada é
  // liberado — só o mínimo para as telas não quebrarem sem API real.
  http.get('/api/planos/:id/rede', async () => {
    await delay()
    return HttpResponse.json({ rede: null, servicosDoPlano: [], unidades: [], mapeamentos: [] })
  }),
  http.put('/api/planos/:id/rede', async () => {
    await delay()
    return HttpResponse.json(
      { message: 'Esta barbearia não faz parte de uma rede.', errors: { mapeamentos: ['Esta barbearia não faz parte de uma rede.'] } },
      { status: 422 },
    )
  }),
  http.get('/api/assinatura/rede', async () => {
    await delay()
    return HttpResponse.json({ disponivel: false, motivo: null, assinaturaId: null, planoNome: null, fimDoCicloPago: null, unidades: [] })
  }),
  http.post('/api/assinatura/rede/codigos', async () => {
    await delay()
    return HttpResponse.json(
      { message: 'Unidade inválida.', errors: { unidadeId: ['Escolha uma unidade que aceite o seu plano.'] } },
      { status: 422 },
    )
  }),
  http.delete('/api/assinatura/rede/vinculos/:unidadeId', async () => {
    await delay()
    return HttpResponse.json({ disponivel: false, motivo: null, assinaturaId: null, planoNome: null, fimDoCicloPago: null, unidades: [] })
  }),
  http.get('/api/rede/vinculo', async () => {
    await delay()
    return HttpResponse.json({ vinculo: null, podeVincular: false, motivo: null, impedePlanoLocal: false })
  }),
  http.post('/api/rede/vinculo', async () => {
    await delay()
    const msg = 'Código inválido ou expirado. Gere um novo na unidade onde você assina.'
    return HttpResponse.json({ message: msg, errors: { codigo: [msg] } }, { status: 422 })
  }),
  http.delete('/api/rede/vinculo', async () => {
    await delay()
    return HttpResponse.json({ vinculo: null, podeVincular: false, motivo: null, impedePlanoLocal: false })
  }),

  // Consolidado da rede: sem rede no demo, o dono não tem acesso (o menu não mostra "Rede").
  http.get('/api/rede/consolidado/acesso', async () => {
    await delay()
    return HttpResponse.json({ pode: false })
  }),
  http.get('/api/rede/consolidado', async () => {
    await delay()
    return HttpResponse.json({ message: 'O relatório da rede não está liberado para você.' }, { status: 403 })
  }),

  // Notificações derivadas dos dados do mock (espelha o backend).
  http.get('/api/notificacoes', async () => {
    await delay()
    const notes: Notificacao[] = []
    const agora = Date.now()

    agendamentos
      .filter((a) => a.clienteNome && ['agendado', 'aguardando_pagamento', 'confirmado'].includes(a.status))
      .slice(0, 5)
      .forEach((a, i) => {
        const aguardando = a.status === 'aguardando_pagamento'
        const [, m, d] = String(a.data).split('-')
        const hora = `${String(Math.floor(a.inicioMin / 60)).padStart(2, '0')}:${String(a.inicioMin % 60).padStart(2, '0')}`
        notes.push({
          id: `agendamento:${a.id}`,
          tipo: 'agendamento',
          nivel: aguardando ? 'alerta' : 'sucesso',
          texto: `${aguardando ? 'Aguardando pagamento — ' : 'Novo agendamento — '}${a.clienteNome}, ${d}/${m} às ${hora}`,
          quando: new Date(agora - (i + 1) * 18 * 60_000).toISOString(),
          link: '/admin/agenda',
        })
      })

    const baixos = produtos.filter((p) => p.quantidade < p.minimo).length
    if (baixos > 0) {
      notes.push({
        id: 'estoque-baixo',
        tipo: 'estoque',
        nivel: 'alerta',
        texto: `${baixos} ${baixos === 1 ? 'item abaixo do mínimo' : 'itens abaixo do mínimo'} no estoque`,
        quando: null,
        link: '/admin/estoque',
      })
    }

    assinantes
      .filter((a) => a.status === 'inadimplente')
      .slice(0, 8)
      .forEach((a) => {
        notes.push({
          id: `assinatura:${a.id}`,
          tipo: 'assinatura',
          nivel: 'perigo',
          texto: `Assinatura inadimplente — ${a.clienteNome}${a.planoNome ? ` (${a.planoNome})` : ''}`,
          quando: null,
          link: '/admin/assinaturas',
        })
      })

    return HttpResponse.json(notes)
  }),

  http.get('/api/usuarios', async () => {
    await delay()
    return HttpResponse.json(usuarios)
  }),

  http.post('/api/usuarios', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Usuario> & { senha?: string }
    const erro = validarUsuario(body, null)
    if (erro) return erro

    const novo: Usuario = {
      id: String(Math.max(0, ...usuarios.map((u) => Number(u.id))) + 1),
      nome: (body.nome ?? '').trim(),
      email: (body.email ?? '').trim(),
      perfil: body.perfil ?? 'recepcao',
      barbeiroId: body.perfil === 'barbeiro' ? (body.barbeiroId ?? undefined) : undefined,
    }
    usuarios.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/usuarios/:id/acesso', async ({ params, request }) => {
    await delay()
    const alvo = usuarios.find((u) => u.id === params.id)
    if (!alvo) return new HttpResponse(null, { status: 404 })
    const { ativo } = (await request.json()) as { ativo: boolean }
    if (!ativo && alvo.id === usuarios[0].id) {
      return HttpResponse.json(
        { message: 'Você não pode desativar o seu próprio acesso.', errors: { ativo: ['Você não pode desativar o seu próprio acesso.'] } },
        { status: 422 },
      )
    }
    alvo.ativo = ativo
    return HttpResponse.json(alvo)
  }),

  http.patch('/api/usuarios/:id', async ({ params, request }) => {
    await delay()
    const idx = usuarios.findIndex((u) => u.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })

    const body = (await request.json()) as Partial<Usuario> & { senha?: string }
    const erro = validarUsuario(body, usuarios[idx])
    if (erro) return erro

    usuarios[idx] = {
      ...usuarios[idx],
      nome: (body.nome ?? usuarios[idx].nome).trim(),
      email: (body.email ?? usuarios[idx].email).trim(),
      perfil: body.perfil ?? usuarios[idx].perfil,
      barbeiroId: body.perfil === 'barbeiro' ? (body.barbeiroId ?? undefined) : undefined,
    }
    return HttpResponse.json(usuarios[idx])
  }),

  http.get('/api/comandas', async () => {
    await delay()
    return HttpResponse.json(comandas)
  }),

  http.patch('/api/comandas/:id', async ({ params, request }) => {
    await delay()
    const idx = comandas.findIndex((c) => c.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Comanda>
    comandas[idx] = { ...comandas[idx], ...patch }
    return HttpResponse.json(comandas[idx])
  }),

  http.post('/api/comandas', async ({ request }) => {
    await delay()
    const body = (await request.json()) as { agendamentoId?: string; clienteId?: string; barbeiroId?: string }
    const ag = body.agendamentoId ? agendamentos.find((a) => a.id === body.agendamentoId) : undefined
    if (ag) {
      const existente = comandas.find((c) => c.agendamentoId === ag.id && c.status === 'aberta')
      if (existente) return HttpResponse.json(existente)
    }
    const cliente = clientes.find((c) => c.id === (ag?.clienteId ?? body.clienteId))
    if (!cliente) return erro422('Cliente não encontrado.')
    const barbeiro = barbeiros.find((b) => b.id === (ag?.barbeiroId ?? body.barbeiroId))
    const itens: ComandaItem[] = []
    if (ag) {
      const servico = servicos.find((s) => s.id === ag.servicoId)
      // Pago pelo site na hora de marcar: o serviço entra quitado.
      const pagoOnline = !!ag.pago && ['pix', 'cartao', 'antecipado'].includes(ag.formaPagamento ?? '')
      itens.push({
        id: `i${Date.now()}`, nome: ag.servicoNome, tipo: 'servico', quantidade: 1, servicoId: ag.servicoId, valor: servico?.preco ?? 0, coberto: false,
        ...(pagoOnline ? { pagoOnline: true, observacao: 'Pago pelo site' } : {}),
      })
    }
    const nova: Comanda = {
      id: `cd${Date.now()}`,
      numero: String(comandas.length + 1),
      clienteId: cliente.id,
      clienteNome: cliente.nome,
      barbeiroId: barbeiro?.id ?? '',
      barbeiroNome: barbeiro?.nome ?? '—',
      agendamentoId: ag?.id,
      status: 'aberta',
      assinante: !!cliente.planoId,
      itens,
    }
    comandas.push(nova)
    return HttpResponse.json(nova, { status: 201 })
  }),

  http.post('/api/comandas/:id/itens', async ({ params, request }) => {
    await delay()
    const comanda = comandas.find((c) => c.id === params.id)
    if (!comanda) return new HttpResponse(null, { status: 404 })
    const body = (await request.json()) as { tipo: 'servico' | 'produto'; servicoId?: string; produtoId?: string; quantidade?: number }
    const q = body.quantidade ?? 1
    if (body.tipo === 'produto') {
      const p = produtos.find((x) => x.id === body.produtoId)
      if (!p) return erro422('Produto não encontrado.')
      if (p.quantidade < q) return erro422(`Estoque insuficiente de ${p.nome} (disponível: ${p.quantidade}).`)
      p.quantidade -= q
      comanda.itens.push({ id: `i${Date.now()}`, nome: p.nome, tipo: 'produto', quantidade: q, produtoId: p.id, valor: p.venda ?? 0, coberto: false })
    } else {
      const s = servicos.find((x) => x.id === body.servicoId)
      if (!s) return erro422('Serviço não encontrado.')
      comanda.itens.push({ id: `i${Date.now()}`, nome: s.nome, tipo: 'servico', quantidade: q, servicoId: s.id, valor: s.preco, coberto: false })
    }
    return HttpResponse.json(comanda, { status: 201 })
  }),

  http.delete('/api/comandas/:id/itens/:itemId', async ({ params }) => {
    await delay()
    const comanda = comandas.find((c) => c.id === params.id)
    if (!comanda) return new HttpResponse(null, { status: 404 })
    const idx = comanda.itens.findIndex((i) => i.id === params.itemId)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const [removido] = comanda.itens.splice(idx, 1)
    if (removido.tipo === 'produto' && removido.produtoId) {
      const p = produtos.find((x) => x.id === removido.produtoId)
      if (p) p.quantidade += removido.quantidade
    }
    return HttpResponse.json(comanda)
  }),

  http.post('/api/comandas/:id/pagar', async ({ params, request }) => {
    await delay()
    const round = (n: number) => Math.round(n * 100) / 100
    const comanda = comandas.find((c) => c.id === params.id)
    if (!comanda) return new HttpResponse(null, { status: 404 })
    const body = (await request.json()) as { pagamentos: { forma: string; valor: number }[] }
    const total = round(comanda.itens.reduce((s, i) => s + (i.coberto || i.pagoOnline ? 0 : i.valor * i.quantidade), 0))
    if (comanda.itens.length === 0) return erro422('Lance ao menos um item antes de fechar a comanda.')
    const soma = round((body.pagamentos ?? []).reduce((s, p) => s + (p.valor || 0), 0))
    if (Math.abs(soma - total) > 0.01) return erro422('A soma dos pagamentos deve ser igual ao total da comanda.')
    const creditoUsado = round((body.pagamentos ?? []).filter((p) => p.forma === 'credito').reduce((s, p) => s + p.valor, 0))
    const cliente = clientes.find((c) => c.id === comanda.clienteId)
    if (creditoUsado > 0 && cliente) {
      if ((cliente.creditos ?? 0) + 0.01 < creditoUsado) return erro422('Créditos insuficientes do cliente.')
      cliente.creditos = round((cliente.creditos ?? 0) - creditoUsado)
    }
    // Alimenta os totais do caixa aberto por forma de pagamento.
    if (caixaState.aberto) {
      for (const p of body.pagamentos ?? []) {
        const f = p.forma as 'pix' | 'dinheiro' | 'cartao' | 'credito'
        if (f in caixaState.totais) caixaState.totais[f] = round2(caixaState.totais[f] + (p.valor || 0))
      }
    }
    comanda.status = 'fechada'
    return HttpResponse.json(comanda)
  }),

  http.get('/api/caixa', async () => {
    await delay()
    return HttpResponse.json(resumoCaixa())
  }),

  http.get('/api/relatorios', async ({ request }) => {
    await delay()
    const url = new URL(request.url)
    // Demo: plano com relatórios avançados (nada bloqueado).
    return HttpResponse.json({ periodo: { de: url.searchParams.get('de'), ate: url.searchParams.get('ate') }, avancado: true, bloqueados: [] })
  }),

  http.post('/api/caixa/abrir', async ({ request }) => {
    await delay()
    if (caixaState.aberto) return erro422('Já existe um caixa aberto. Feche-o antes de abrir outro.')
    const body = (await request.json()) as { valorInicial: number }
    caixaState = {
      aberto: true,
      id: `cx${Date.now()}`,
      abertoPorNome: 'Ricardo Amaral',
      valorInicial: round2(body.valorInicial ?? 0),
      abertoEm: new Date().toISOString(),
      totais: { pix: 0, dinheiro: 0, cartao: 0, credito: 0 },
      sangrias: 0,
      suprimentos: 0,
    }
    return HttpResponse.json(resumoCaixa(), { status: 201 })
  }),

  http.post('/api/caixa/movimento', async ({ request }) => {
    await delay()
    if (!caixaState.aberto) return erro422('Nenhum caixa aberto.')
    const body = (await request.json()) as { tipo: string; valor: number }
    if (body.tipo === 'sangria') caixaState.sangrias = round2(caixaState.sangrias + (body.valor || 0))
    else caixaState.suprimentos = round2(caixaState.suprimentos + (body.valor || 0))
    return HttpResponse.json(resumoCaixa(), { status: 201 })
  }),

  http.post('/api/caixa/fechar', async ({ request }) => {
    await delay()
    if (!caixaState.aberto) return erro422('Nenhum caixa aberto.')
    const body = (await request.json()) as { valorInformado: number }
    const esperado = resumoCaixa().dinheiroEsperado ?? 0
    const diferenca = round2((body.valorInformado ?? 0) - esperado)
    caixaState = { ...caixaState, aberto: false }
    return HttpResponse.json({ fechado: true, valorEsperado: esperado, valorInformado: round2(body.valorInformado ?? 0), diferenca })
  }),
]
