import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { stubBrowserApis } from '@/features/landing/test-utils'
import type { ProvisioningStatus, ProvisioningStep } from './api'
import { ProvisioningPage } from './ProvisioningPage'
import { progresso, tempoDecorrido } from './provisioning/progress'

stubBrowserApis({ reducedMotion: true })

const h = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('./api', () => ({ fetchProvisioningStatus: h.fetch }))

const TOKEN = 'a'.repeat(64)

const ETAPAS: Array<Omit<ProvisioningStep, 'state' | 'detail'>> = [
  { key: 'cadastro', label: 'Cadastro confirmado', description: 'Recebemos seus dados.' },
  { key: 'endereco', label: 'Reservando seu endereço', description: 'Criando carecas.awcode.test.' },
  { key: 'dns', label: 'Configurando o DNS', description: 'Apontando o endereço.' },
  { key: 'sistema', label: 'Conectando ao sistema', description: 'Ligando o endereço ao painel.' },
  { key: 'https', label: 'Ativando a conexão segura', description: 'Emitindo o certificado HTTPS.' },
  { key: 'pronto', label: 'Barbearia no ar', description: 'Tudo pronto.' },
]

function status(estados: ProvisioningStep['state'][], extra: Partial<ProvisioningStatus> = {}): ProvisioningStatus {
  return {
    status: 'verifying_dns',
    statusLabel: 'Verificando DNS',
    ready: false,
    failed: false,
    retrying: false,
    tenant: { nome: 'Carecas', subdomain: 'carecas' },
    domain: 'carecas.awcode.test',
    steps: ETAPAS.map((e, i) => ({
      ...e,
      state: estados[i],
      detail: estados[i] === 'current' ? 'Aguardando o DNS se propagar' : null,
    })),
    loginUrl: null,
    siteUrl: null,
    startedAt: '2026-10-06T12:00:00Z',
    completedAt: null,
    updatedAt: '2026-10-06T12:01:00Z',
    ...extra,
  }
}

const EM_ANDAMENTO: ProvisioningStep['state'][] = ['done', 'done', 'current', 'pending', 'pending', 'pending']

function renderPage(token = TOKEN) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/cadastro/processando?token=${token}`]}>
        <ProvisioningPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.fetch.mockReset()
})

describe('ProvisioningPage', () => {
  it('mostra etapas concluídas, a atual e as próximas', async () => {
    h.fetch.mockResolvedValue(status(EM_ANDAMENTO))
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Preparando Carecas' })).toBeInTheDocument()
    expect(screen.getByText('Etapa 3 de 6')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Progresso da ativação' })).toHaveAttribute('aria-valuenow', '42')
    expect(screen.getByText('carecas.awcode.test')).toBeInTheDocument()

    const etapas = within(screen.getByRole('list', { name: 'Etapas da ativação' })).getAllByRole('listitem')
    expect(etapas.map((li) => li.dataset.state)).toEqual(EM_ANDAMENTO)
    expect(within(etapas[0]).getByText('Concluído')).toBeInTheDocument()
    expect(within(etapas[2]).getByText('Em andamento')).toBeInTheDocument()
    expect(within(etapas[3]).getByText('A seguir')).toBeInTheDocument()

    // A etapa atual vem aberta com a subetapa; as outras, fechadas.
    expect(within(etapas[2]).getByText('Aguardando o DNS se propagar')).toBeInTheDocument()
    expect(screen.queryByText('Ligando o endereço ao painel.')).not.toBeInTheDocument()
  })

  it('abre os detalhes de qualquer etapa ao clicar', async () => {
    const user = userEvent.setup()
    h.fetch.mockResolvedValue(status(EM_ANDAMENTO))
    renderPage()

    const botao = await screen.findByRole('button', { name: /Conectando ao sistema/ })
    expect(botao).toHaveAttribute('aria-expanded', 'false')
    await user.click(botao)
    expect(botao).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Ligando o endereço ao painel.')).toBeInTheDocument()
  })

  it('avisa quando a etapa está demorando e o sistema vai tentar de novo', async () => {
    h.fetch.mockResolvedValue(status(EM_ANDAMENTO, { retrying: true }))
    renderPage()

    expect(await screen.findByText(/levando um pouco mais que o normal/)).toBeInTheDocument()
  })

  it('mostra onde parou quando a ativação falha', async () => {
    h.fetch.mockResolvedValue(
      status(['done', 'done', 'done', 'failed', 'pending', 'pending'], { status: 'failed', failed: true }),
    )
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Precisamos de um instante' })).toBeInTheDocument()
    expect(screen.getByText(/Paramos em "Conectando ao sistema"/)).toBeInTheDocument()
    expect(screen.getByText('Com problema')).toBeInTheDocument()
  })

  it('quando fica pronta, leva ao painel e à página da barbearia', async () => {
    h.fetch.mockResolvedValue(
      status(Array(6).fill('done'), {
        status: 'active',
        ready: true,
        loginUrl: 'https://carecas.awcode.test/admin/login',
        siteUrl: 'https://carecas.awcode.test/',
        completedAt: '2026-10-06T12:04:00Z',
      }),
    )
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Carecas está no ar!' })).toBeInTheDocument()
    expect(screen.getByText(/Tudo configurado em 4 min/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Entrar no painel/ })).toHaveAttribute('href', 'https://carecas.awcode.test/admin/login')
    expect(screen.getByRole('link', { name: /Ver minha página/ })).toHaveAttribute('href', 'https://carecas.awcode.test/')
    expect(screen.getByRole('img', { name: 'Conexão segura ativa' })).toBeInTheDocument()
  })

  it('copia o link de acompanhamento', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    h.fetch.mockResolvedValue(status(EM_ANDAMENTO))
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Copiar link' }))
    expect(writeText).toHaveBeenCalledWith(window.location.href)
  })

  it('token inválido não consulta o servidor', () => {
    renderPage('curto')
    expect(screen.getByRole('heading', { name: 'Link de acompanhamento inválido' })).toBeInTheDocument()
    expect(h.fetch).not.toHaveBeenCalled()
  })
})

describe('progresso', () => {
  it('conta meia etapa pela atual e 100% só quando pronta', () => {
    expect(progresso(status(EM_ANDAMENTO))).toBe(42)
    expect(progresso(status(Array(6).fill('done'), { ready: true }))).toBe(100)
  })

  it('formata o tempo desde a última verificação', () => {
    const agora = Date.parse('2026-10-06T12:10:00Z')
    expect(tempoDecorrido(agora - 2000, agora)).toBe('agora')
    expect(tempoDecorrido(agora - 30_000, agora)).toBe('há 30 s')
    expect(tempoDecorrido(agora - 5 * 60_000, agora)).toBe('há 5 min')
  })
})
