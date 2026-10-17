import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/lib/http'
import type { AcessosConsolidado, CopiaDeConfiguracoes, OrganizationDetail } from './api'
import { OrganizationDetailPage } from './OrganizationsPage'

const detalhe = (extra: Partial<OrganizationDetail> = {}): OrganizationDetail => ({
  id: 'r1', nome: 'Rede Premium', slug: 'premium', status: 'active', matrizId: 'm', matrizNome: 'Premium Centro', unidades: 3,
  unidadesLista: [
    { id: 'm', nome: 'Premium Centro', subdomain: 'centro', status: 'active', matriz: true },
    { id: 'f', nome: 'Premium Shopping', subdomain: 'shopping', status: 'active', matriz: false },
    { id: 'g', nome: 'Premium Bairro', subdomain: 'bairro', status: 'active', matriz: false },
  ],
  ...extra,
})

const previa: CopiaDeConfiguracoes = {
  previa: true,
  matriz: { id: 'm', nome: 'Premium Centro' },
  grupos: ['lembrete', 'faltas'],
  versao: 'VERSAO_PREVIA',
  unidades: [
    {
      id: 'f', nome: 'Premium Shopping', resultado: 'diferencas',
      mudancas: [
        { grupo: 'lembrete', campo: 'reminderLeadMinutes', de: 1440, para: 120 },
        { grupo: 'faltas', campo: 'faltasParaBloqueio', de: null, para: 3 },
      ],
      pulados: [{ grupo: 'faltas', campo: 'sinalObrigatorio', motivo: 'A unidade não tem pagamento online ligado; o sinal obrigatório dela fica como está.' }],
    },
  ],
}
const aplicado: CopiaDeConfiguracoes = {
  ...previa,
  previa: false,
  unidades: [{ ...previa.unidades[0], resultado: 'aplicado' }],
}

const acessos = (ativo: boolean): AcessosConsolidado => ({
  donos: [
    {
      userId: '7', nome: 'Ricardo Amaral', email: 'ricardo@premium.com', ativo,
      concedidoEm: ativo ? '2026-10-10T12:00:00-03:00' : null, elegivel: true, motivo: null,
    },
  ],
})

const h = vi.hoisted(() => ({
  listOrganizations: vi.fn(),
  getOrganization: vi.fn(),
  listTenants: vi.fn(),
  createOrganization: vi.fn(),
  addOrganizationUnit: vi.fn(),
  updateOrganization: vi.fn(),
  removeOrganizationUnit: vi.fn(),
  listPlans: vi.fn(),
  setUnitCoverage: vi.fn(),
  copyMatrixSettings: vi.fn(),
  listConsolidatedAccess: vi.fn(),
  grantConsolidatedAccess: vi.fn(),
  revokeConsolidatedAccess: vi.fn(),
}))
vi.mock('./api', () => h)
vi.mock('./LoginGestores', () => ({ LoginGestores: () => null }))

function renderDetalhe() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/platform/redes/r1']}>
        <Routes>
          <Route path="/platform/redes/:id" element={<OrganizationDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const secaoCopia = () => screen.findByRole('region', { name: 'Copiar configurações da matriz' })
const secaoAcessos = () => screen.findByRole('region', { name: 'Relatório consolidado' })

beforeEach(() => {
  Object.values(h).forEach((f) => f.mockReset())
  h.getOrganization.mockResolvedValue(detalhe())
  h.listConsolidatedAccess.mockResolvedValue(acessos(false))
})

async function escolher(secao: HTMLElement, user: ReturnType<typeof userEvent.setup>, rotulos: (string | RegExp)[]) {
  for (const r of rotulos) await user.click(within(secao).getByRole('checkbox', { name: r }))
}

describe('Copiar configurações da matriz (plataforma)', () => {
  it('mostra as diferenças por unidade e copia exatamente o que a prévia mostrou', async () => {
    const user = userEvent.setup()
    h.copyMatrixSettings.mockImplementation(async (_id, p: { previa: boolean }) => (p.previa ? previa : aplicado))
    renderDetalhe()
    const secao = await secaoCopia()

    const copiar = within(secao).getByRole('button', { name: 'Copiar' })
    const ver = within(secao).getByRole('button', { name: 'Ver diferenças' })
    expect(ver).toBeDisabled()
    // A matriz não é destino da cópia.
    expect(within(secao).queryByRole('checkbox', { name: 'Premium Centro' })).not.toBeInTheDocument()

    await escolher(secao, user, [/Lembrete pelo WhatsApp/, /Proteção contra faltas/, 'Premium Shopping'])
    expect(copiar).toBeDisabled()
    await user.click(ver)

    await waitFor(() => expect(h.copyMatrixSettings).toHaveBeenCalledWith('r1', { grupos: ['lembrete', 'faltas'], unidades: ['f'], previa: true }))
    const unidade = await within(secao).findByRole('listitem', { name: 'Premium Shopping' })
    expect(unidade).toHaveTextContent('Vai mudar')
    expect(unidade).toHaveTextContent('Lembrete pelo WhatsApp: 1 dia antes → 2h antes')
    expect(unidade).toHaveTextContent('Faltas para bloquear: Não bloqueia → 3')
    expect(unidade).toHaveTextContent('Sinal obrigatório: A unidade não tem pagamento online ligado; o sinal obrigatório dela fica como está.')
    // Leitor de tela: a chegada da prévia é anunciada numa região sempre montada.
    expect(within(secao).getByRole('status')).toHaveTextContent('Diferenças prontas: 1 de 1 unidade vão mudar.')

    await user.click(copiar)
    const dialogo = await screen.findByRole('dialog', { name: 'Copiar as configurações da matriz?' })
    expect(h.copyMatrixSettings).toHaveBeenCalledTimes(1)
    await user.click(within(dialogo).getByRole('button', { name: 'Copiar' }))

    // Envia a versão da prévia confirmada: se a matriz mudou desde então, o servidor recusa.
    await waitFor(() =>
      expect(h.copyMatrixSettings).toHaveBeenLastCalledWith('r1', { grupos: ['lembrete', 'faltas'], unidades: ['f'], previa: false, versao: 'VERSAO_PREVIA' }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await within(secao).findByText('Resultado')).toBeInTheDocument()
    expect(within(secao).getByRole('listitem', { name: 'Premium Shopping' })).toHaveTextContent('Copiado')
    expect(within(secao).getByRole('status')).toHaveTextContent('Cópia concluída: 1 copiada(s), 0 sem mudanças, 0 não copiada(s).')
    // Depois de copiar, a prévia antiga não vale mais.
    expect(within(secao).queryByText('Diferenças')).not.toBeInTheDocument()
    expect(copiar).toBeDisabled()
  })

  it('mudar os grupos ou as unidades descarta a prévia e trava o copiar', async () => {
    const user = userEvent.setup()
    h.copyMatrixSettings.mockResolvedValue(previa)
    renderDetalhe()
    const secao = await secaoCopia()

    await escolher(secao, user, [/Lembrete pelo WhatsApp/, /Proteção contra faltas/, 'Premium Shopping'])
    await user.click(within(secao).getByRole('button', { name: 'Ver diferenças' }))
    await within(secao).findByText('Diferenças')
    expect(within(secao).getByRole('button', { name: 'Copiar' })).toBeEnabled()

    await escolher(secao, user, ['Premium Bairro'])
    expect(within(secao).queryByText('Diferenças')).not.toBeInTheDocument()
    expect(within(secao).getByRole('button', { name: 'Copiar' })).toBeDisabled()

    // Voltar à mesma seleção não ressuscita a prévia de antes de outra mudança de grupo.
    await escolher(secao, user, ['Premium Bairro', /Fidelidade/])
    expect(within(secao).queryByText('Diferenças')).not.toBeInTheDocument()
    expect(within(secao).getByRole('button', { name: 'Copiar' })).toBeDisabled()
  })

  it('prévia que chega depois de mudar a seleção não é mostrada', async () => {
    const user = userEvent.setup()
    let responder: (v: CopiaDeConfiguracoes) => void = () => {}
    h.copyMatrixSettings.mockImplementation(() => new Promise((r) => { responder = r }))
    renderDetalhe()
    const secao = await secaoCopia()

    await escolher(secao, user, [/Lembrete pelo WhatsApp/, 'Premium Shopping'])
    await user.click(within(secao).getByRole('button', { name: 'Ver diferenças' }))
    await escolher(secao, user, ['Premium Bairro'])
    responder(previa)

    await waitFor(() => expect(within(secao).getByRole('button', { name: 'Ver diferenças' })).toBeEnabled())
    expect(within(secao).queryByText('Diferenças')).not.toBeInTheDocument()
    expect(within(secao).getByRole('button', { name: 'Copiar' })).toBeDisabled()
  })

  it('prévia só com campos que não podem ser copiados mostra "Não será copiado", não "igual"', async () => {
    const user = userEvent.setup()
    h.copyMatrixSettings.mockResolvedValue({
      ...previa,
      unidades: [{ ...previa.unidades[0], resultado: 'pulado', mudancas: [] }],
    })
    renderDetalhe()
    const secao = await secaoCopia()

    await escolher(secao, user, [/Proteção contra faltas/, 'Premium Shopping'])
    await user.click(within(secao).getByRole('button', { name: 'Ver diferenças' }))
    const unidade = await within(secao).findByRole('listitem', { name: 'Premium Shopping' })
    expect(unidade).toHaveTextContent('Não será copiado')
    expect(unidade).not.toHaveTextContent('Já igual à matriz')
    expect(unidade).toHaveTextContent('o sinal obrigatório dela fica como está.')
    expect(within(secao).getByRole('button', { name: 'Copiar' })).toBeDisabled()
  })

  it('matriz mudou depois da prévia (422 versao): mostra o motivo e exige nova prévia', async () => {
    const user = userEvent.setup()
    const motivo = 'As configurações da matriz ou a escolha mudaram depois da prévia. Veja as diferenças de novo antes de copiar.'
    h.copyMatrixSettings.mockResolvedValueOnce(previa).mockRejectedValueOnce(new ApiError(422, motivo, { versao: [motivo] }))
    renderDetalhe()
    const secao = await secaoCopia()

    await escolher(secao, user, [/Lembrete pelo WhatsApp/, 'Premium Shopping'])
    await user.click(within(secao).getByRole('button', { name: 'Ver diferenças' }))
    await within(secao).findByText('Diferenças')
    await user.click(within(secao).getByRole('button', { name: 'Copiar' }))
    const dialogo = await screen.findByRole('dialog')
    await user.click(within(dialogo).getByRole('button', { name: 'Copiar' }))

    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(motivo)
    // Confirmar de novo não reenvia a prévia antiga.
    await user.click(within(dialogo).getByRole('button', { name: 'Copiar' }))
    expect(h.copyMatrixSettings).toHaveBeenCalledTimes(2)
    await user.click(within(dialogo).getByRole('button', { name: 'Voltar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(within(secao).queryByText('Diferenças')).not.toBeInTheDocument()
    expect(within(secao).getByRole('button', { name: 'Copiar' })).toBeDisabled()
  })

  it('unidade já igual à matriz não habilita o copiar', async () => {
    const user = userEvent.setup()
    h.copyMatrixSettings.mockResolvedValue({ ...previa, unidades: [{ id: 'f', nome: 'Premium Shopping', resultado: 'igual', mudancas: [], pulados: [] }] })
    renderDetalhe()
    const secao = await secaoCopia()

    await escolher(secao, user, [/Fidelidade/, 'Premium Shopping'])
    await user.click(within(secao).getByRole('button', { name: 'Ver diferenças' }))
    expect(await within(secao).findByRole('listitem', { name: 'Premium Shopping' })).toHaveTextContent('Já igual à matriz')
    expect(within(secao).getByRole('button', { name: 'Copiar' })).toBeDisabled()
  })

  it('erro na prévia e na cópia aparece na tela', async () => {
    const user = userEvent.setup()
    h.copyMatrixSettings.mockRejectedValueOnce(new ApiError(422, 'Esta unidade não faz parte da rede.', { unidades: ['Esta unidade não faz parte da rede.'] }))
    renderDetalhe()
    const secao = await secaoCopia()

    await escolher(secao, user, [/Regras de agendamento/, 'Premium Shopping'])
    await user.click(within(secao).getByRole('button', { name: 'Ver diferenças' }))
    expect(await within(secao).findByRole('alert')).toHaveTextContent('Esta unidade não faz parte da rede.')

    h.copyMatrixSettings.mockResolvedValueOnce(previa)
    await user.click(within(secao).getByRole('button', { name: 'Ver diferenças' }))
    await within(secao).findByText('Diferenças')
    expect(within(secao).queryByRole('alert')).not.toBeInTheDocument()

    h.copyMatrixSettings.mockRejectedValueOnce(new ApiError(422, 'A rede está desativada.'))
    await user.click(within(secao).getByRole('button', { name: 'Copiar' }))
    const dialogo = await screen.findByRole('dialog')
    await user.click(within(dialogo).getByRole('button', { name: 'Copiar' }))
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('A rede está desativada.')
  })

  it('sem matriz explica o que falta, mas as concessões antigas continuam visíveis e retiráveis', async () => {
    h.getOrganization.mockResolvedValue(detalhe({ matrizId: null, matrizNome: null }))
    h.listConsolidatedAccess.mockResolvedValue({
      donos: [{ ...acessos(true).donos[0], elegivel: false, motivo: 'Não é da matriz atual da rede.' }],
    })
    renderDetalhe()
    const secao = await secaoCopia()
    expect(secao).toHaveTextContent('Escolha a matriz da rede para copiar as configurações dela.')
    expect(within(secao).queryByRole('button', { name: 'Ver diferenças' })).not.toBeInTheDocument()
    const acesso = await secaoAcessos()
    expect(acesso).toHaveTextContent('Escolha a matriz da rede para liberar o consolidado.')
    expect(await within(acesso).findByText('Não é da matriz atual da rede.')).toBeInTheDocument()
    expect(within(acesso).getByRole('button', { name: 'Retirar acesso de Ricardo Amaral' })).toBeInTheDocument()
  })
})

describe('Acesso ao relatório consolidado (plataforma)', () => {
  it('libera e retira (com confirmação) o acesso de um dono da matriz', async () => {
    const user = userEvent.setup()
    h.grantConsolidatedAccess.mockResolvedValue(acessos(true))
    h.revokeConsolidatedAccess.mockResolvedValue(undefined)
    renderDetalhe()
    const secao = await secaoAcessos()

    expect(await within(secao).findByText('Ricardo Amaral')).toBeInTheDocument()
    expect(secao).toHaveTextContent('sem acesso')
    await user.click(within(secao).getByRole('button', { name: 'Liberar acesso para Ricardo Amaral' }))
    await waitFor(() => expect(h.grantConsolidatedAccess).toHaveBeenCalledWith('r1', '7'))
    expect(await within(secao).findByText(/com acesso desde 10\/10\/2026/)).toBeInTheDocument()

    h.listConsolidatedAccess.mockResolvedValue(acessos(false))
    await user.click(within(secao).getByRole('button', { name: 'Retirar acesso de Ricardo Amaral' }))
    expect(h.revokeConsolidatedAccess).not.toHaveBeenCalled()
    const dialogo = await screen.findByRole('dialog', { name: 'Retirar o acesso ao consolidado?' })
    await user.click(within(dialogo).getByRole('button', { name: 'Retirar acesso' }))
    await waitFor(() => expect(h.revokeConsolidatedAccess).toHaveBeenCalledWith('r1', '7'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await within(secao).findByRole('button', { name: 'Liberar acesso para Ricardo Amaral' })).toBeInTheDocument()
  })

  it('recusa do servidor ao liberar aparece na tela', async () => {
    const user = userEvent.setup()
    h.grantConsolidatedAccess.mockRejectedValue(new ApiError(422, 'Só donos ativos da matriz podem ter acesso.', { userId: ['Só donos ativos da matriz podem ter acesso.'] }))
    renderDetalhe()
    const secao = await secaoAcessos()

    await user.click(await within(secao).findByRole('button', { name: 'Liberar acesso para Ricardo Amaral' }))
    expect(await within(secao).findByRole('alert')).toHaveTextContent('Só donos ativos da matriz podem ter acesso.')
  })

  it('concessão que perdeu a validade aparece como indisponível, com o motivo, e pode ser retirada', async () => {
    const user = userEvent.setup()
    h.listConsolidatedAccess.mockResolvedValue({
      donos: [
        { userId: '8', nome: 'Ana Lima', email: 'ana@premium.com', ativo: false, concedidoEm: null, elegivel: true, motivo: null },
        {
          userId: '7', nome: 'Ricardo Amaral', email: 'ricardo@premium.com', ativo: true, concedidoEm: '2026-10-10T12:00:00-03:00',
          elegivel: false, motivo: 'Não é mais dono da matriz.',
        },
        { userId: '9', nome: 'Caio Reis', email: 'caio@premium.com', ativo: false, concedidoEm: null, elegivel: false, motivo: 'A conta está desativada.' },
      ],
    })
    h.revokeConsolidatedAccess.mockResolvedValue(undefined)
    renderDetalhe()
    const secao = await secaoAcessos()

    const ricardo = await within(secao).findByRole('listitem', { name: 'Ricardo Amaral' })
    expect(ricardo).toHaveTextContent('Indisponível')
    expect(ricardo).toHaveTextContent('Não é mais dono da matriz.')
    expect(ricardo).toHaveTextContent('acesso concedido desde 10/10/2026, sem efeito agora')
    expect(ricardo).toHaveTextContent('volta a valer sozinha se a pessoa voltar a se encaixar')
    // Não se oferece liberar para quem não pode usar.
    const caio = within(secao).getByRole('listitem', { name: 'Caio Reis' })
    expect(caio).toHaveTextContent('A conta está desativada.')
    expect(within(caio).queryByRole('button')).not.toBeInTheDocument()
    expect(within(secao).getByRole('button', { name: 'Liberar acesso para Ana Lima' })).toBeInTheDocument()

    await user.click(within(ricardo).getByRole('button', { name: 'Retirar acesso de Ricardo Amaral' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Retirar o acesso ao consolidado?' })
    await user.click(within(dialogo).getByRole('button', { name: 'Retirar acesso' }))
    await waitFor(() => expect(h.revokeConsolidatedAccess).toHaveBeenCalledWith('r1', '7'))
  })

  it('matriz sem dono ativo', async () => {
    h.listConsolidatedAccess.mockResolvedValue({ donos: [] })
    renderDetalhe()
    expect(await within(await secaoAcessos()).findByText('A matriz não tem dono ativo na equipe e não há acessos concedidos.')).toBeInTheDocument()
  })
})
