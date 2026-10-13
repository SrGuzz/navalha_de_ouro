import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fetchPlans, type OnboardingPlan } from '@/features/onboarding/api'
import { stubBrowserApis } from './test-utils'
import { LandingPage } from './LandingPage'

vi.mock('@/features/onboarding/api', () => ({ fetchPlans: vi.fn() }))

const PLANOS: OnboardingPlan[] = [
  { id: 'saas-start', nome: 'Start', priceOnRequest: false, preco: '0.00', billingInterval: 'monthly', trialDays: 0, maxBarbers: 2, maxUsers: 3, features: ['agenda'] },
  { id: 'saas-pro', nome: 'Pro', priceOnRequest: false, preco: '129.90', billingInterval: 'monthly', trialDays: 14, maxBarbers: 8, maxUsers: 15, maxClients: 500, maxWhatsappMessages: 2000, popular: true, features: ['online_payments', 'recurso_desconhecido'] },
  { id: 'saas-premium', nome: 'Premium', priceOnRequest: false, preco: '299.90', billingInterval: 'monthly', trialDays: 14, maxBarbers: null, maxUsers: null, maxWhatsappMessages: null, features: [] },
  { id: 'saas-rede', nome: 'Rede', priceOnRequest: true, preco: null, billingInterval: 'monthly', trialDays: 0, maxBarbers: 20, maxUsers: 40, features: [] },
]

/** Folga para o Suspense das seções lazy quando a suíte roda em paralelo. */
const ESPERA = { timeout: 10_000 }

function renderLanding() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

// As seções abaixo da dobra são lazy: pré-carrega o chunk para o Suspense resolver logo.
beforeAll(async () => {
  await import('./sections/BelowFold')
}, 60_000)

beforeEach(() => {
  stubBrowserApis({ reducedMotion: false })
  vi.mocked(fetchPlans).mockReset()
  vi.mocked(fetchPlans).mockResolvedValue(PLANOS)
})

describe('LandingPage (domínio raiz)', () => {
  it('apresenta a AW Code e o produto, com o título principal', () => {
    renderLanding()
    expect(screen.getAllByRole('img', { name: 'Navalha' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('img', { name: 'AW Code' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: /a tecnologia que coloca sua barbearia no controle/i })).toBeInTheDocument()
    expect(screen.getAllByText(/Navalha/).length).toBeGreaterThan(0)
    expect(document.title).toBe('Navalha: sistema para barbearia com agenda online | AW Code')
  })

  it('leva o dono ao painel da barbearia e o cadastro ao app.<domínio>', () => {
    renderLanding()
    const entradas = [
      ...screen.getAllByRole('link', { name: 'Entrar' }),
      ...screen.getAllByRole('link', { name: 'Entrar na minha barbearia' }),
    ]
    expect(entradas.length).toBeGreaterThan(0)
    for (const link of entradas) {
      expect(link).toHaveAttribute('href', '/entrar')
    }
    expect(screen.getAllByRole('link', { name: /começar agora/i })[0]).toHaveAttribute('href', '/cadastrar-barbearia')
  })

  it('carrega as seções abaixo da dobra e navega por âncoras', async () => {
    renderLanding()
    expect(await screen.findByRole('heading', { name: /a operação inteira, organizada em um só lugar/i }, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /tudo o que a barbearia usa no dia a dia/i })).toBeInTheDocument()
    for (const id of ['produto', 'recursos', 'como-funciona', 'planos', 'contato']) {
      expect(document.getElementById(id)).not.toBeNull()
    }
    const nav = screen.getAllByRole('navigation', { name: 'Seções' })[0]
    expect(within(nav).getByRole('link', { name: 'Planos' })).toHaveAttribute('href', '#planos')
  })

  it('mostra os planos vindos da API, sem preço fixo no código', async () => {
    renderLanding()
    expect(await screen.findByRole('heading', { name: 'Pro' }, ESPERA)).toBeInTheDocument()
    expect(screen.getByText('Grátis')).toBeInTheDocument()
    expect(screen.getByText(/129,90/)).toBeInTheDocument()
    expect(screen.getAllByText('14 dias de teste grátis')).toHaveLength(2)
    expect(screen.getByText('Pagamentos online (PIX e cartão)')).toBeInTheDocument()
    expect(screen.getByText('Profissionais ilimitados')).toBeInTheDocument()
    // Franquia de WhatsApp do plano: número formatado, ilimitado, e nada quando não inclui.
    expect(screen.getByText('Até 2.000 mensagens de WhatsApp/mês')).toBeInTheDocument()
    expect(screen.getByText('Até 500 clientes')).toBeInTheDocument()
    expect(screen.getByText('Mensagens de WhatsApp ilimitadas')).toBeInTheDocument()
    // O plano mais assinado ganha o selo (um só).
    expect(screen.getAllByText('Mais popular')).toHaveLength(1)
    expect(screen.getByText('Mais popular').closest('article')).toHaveTextContent('Pro')
    expect(screen.queryByText('recurso_desconhecido')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Começar com o Pro' })).toHaveAttribute('href', '/cadastrar-barbearia')
  })

  it('plano sob consulta mostra "Sob consulta" e leva ao contato, não ao cadastro', async () => {
    renderLanding()
    const rede = (await screen.findByRole('heading', { name: 'Rede' }, ESPERA)).closest('article') as HTMLElement
    expect(within(rede).getByText('Sob consulta')).toBeInTheDocument()
    expect(within(rede).getByText('Valor combinado com a sua empresa')).toBeInTheDocument()
    expect(within(rede).getByRole('link', { name: 'Fale com nossa equipe' })).toHaveAttribute('href', 'mailto:contato@navalhacode.com.br')
    expect(within(rede).queryByRole('link', { name: /começar com/i })).not.toBeInTheDocument()
  })

  it('sem resposta da API, convida a conhecer os planos no cadastro', async () => {
    vi.mocked(fetchPlans).mockRejectedValue(new Error('offline'))
    renderLanding()
    // A seção tenta de novo uma vez antes de desistir da API.
    expect(await screen.findByRole('link', { name: /conhecer os planos/i }, ESPERA)).toHaveAttribute('href', '/cadastrar-barbearia')
  })

  it('a jornada do cliente é um conjunto de abas acessível', async () => {
    renderLanding()
    const abas = await screen.findByRole('tablist', { name: /jornada do cliente/i }, ESPERA)
    const tabs = within(abas).getAllByRole('tab')
    expect(tabs).toHaveLength(6)
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    tabs[2].click()
    expect(await screen.findByRole('tab', { name: /seleciona o horário/i, selected: true })).toBeInTheDocument()
  })

  it('o rodapé linka termos, privacidade e exclusão de dados', () => {
    renderLanding()
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByRole('link', { name: 'Termos' })).toHaveAttribute('href', '/termos-de-uso')
    expect(within(footer).getByRole('link', { name: 'Privacidade' })).toHaveAttribute('href', '/politica-de-privacidade')
    expect(within(footer).getByRole('link', { name: 'Exclusão de dados' })).toHaveAttribute('href', '/exclusao-de-dados')
  })
})
