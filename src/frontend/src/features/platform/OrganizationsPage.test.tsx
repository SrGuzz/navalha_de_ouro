import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/lib/http'
import type { OrganizationDetail, OrganizationRow } from './api'
import { OrganizationDetailPage, OrganizationsPage } from './OrganizationsPage'

const linha: OrganizationRow = {
  id: 'r1', nome: 'Rede Premium', slug: 'premium', status: 'active', matrizId: 'm', matrizNome: 'Premium Centro', unidades: 2,
}
const detalhe = (extra: Partial<OrganizationDetail> = {}): OrganizationDetail => ({
  ...linha,
  unidadesLista: [
    { id: 'm', nome: 'Premium Centro', subdomain: 'centro', status: 'active', matriz: true },
    { id: 'f', nome: 'Premium Shopping', subdomain: 'shopping', status: 'active', matriz: false },
  ],
  ...extra,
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

function renderEm(rota: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[rota]}>
        <Routes>
          <Route path="/platform/redes" element={<OrganizationsPage />} />
          <Route path="/platform/redes/:id" element={<OrganizationDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => {
  // O Select do Radix usa estas APIs do navegador, que o jsdom não tem.
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  Object.values(h).forEach((f) => f.mockReset())
  h.listPlans.mockResolvedValue([
    { id: 'b', nome: 'Basico', preco: '99.90', ativo: true },
    { id: 'velho', nome: 'Plano antigo', preco: '49.90', ativo: false },
  ])
  h.listOrganizations.mockResolvedValue([linha])
  h.listConsolidatedAccess.mockResolvedValue({ donos: [] })
  h.getOrganization.mockResolvedValue(detalhe())
  h.listTenants.mockResolvedValue({
    data: [
      { id: 'n', nome: 'Premium Bairro', subdomain: 'bairro' },
      { id: 'f', nome: 'Premium Shopping', subdomain: 'shopping' },
    ],
    current_page: 1, last_page: 1, per_page: 8, total: 2,
  })
})

describe('Redes de barbearias (plataforma) — lista', () => {
  it('lista e cria uma rede com endereço normalizado', async () => {
    const user = userEvent.setup()
    h.createOrganization.mockResolvedValue(detalhe({ id: 'r2' }))
    renderEm('/platform/redes')

    expect(await screen.findByRole('link', { name: 'Rede Premium' })).toHaveAttribute('href', '/platform/redes/r1')
    expect(screen.getByText('Premium Centro')).toBeInTheDocument()
    expect(screen.getByText('premium')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Nova rede'), '  Barbearias do Sul ')
    await user.type(screen.getByLabelText('Endereço da rede'), 'Do Sul!')
    expect(screen.getByLabelText('Endereço da rede')).toHaveValue('do-sul-')
    await user.click(screen.getByRole('button', { name: 'Criar rede' }))

    await waitFor(() => expect(h.createOrganization).toHaveBeenCalledWith({ nome: 'Barbearias do Sul', slug: 'do-sul' }))
    await waitFor(() => expect(screen.getByLabelText('Nova rede')).toHaveValue(''))
  })

  it('cria sem endereço quando o campo fica vazio', async () => {
    const user = userEvent.setup()
    h.createOrganization.mockResolvedValue(detalhe({ id: 'r2' }))
    renderEm('/platform/redes')

    await user.type(await screen.findByLabelText('Nova rede'), 'Rede Norte')
    await user.click(screen.getByRole('button', { name: 'Criar rede' }))
    await waitFor(() => expect(h.createOrganization).toHaveBeenCalledWith({ nome: 'Rede Norte' }))
  })

  it('não envia nome curto nem endereço inválido', async () => {
    const user = userEvent.setup()
    renderEm('/platform/redes')

    await user.type(await screen.findByLabelText('Nova rede'), 'ab')
    await user.click(screen.getByRole('button', { name: 'Criar rede' }))
    expect(screen.getByText('O nome precisa de pelo menos 3 letras.')).toBeInTheDocument()
    expect(screen.getByLabelText('Nova rede')).toHaveAttribute('aria-invalid', 'true')

    await user.type(screen.getByLabelText('Nova rede'), 'c')
    await user.type(screen.getByLabelText('Endereço da rede'), 'ab')
    await user.click(screen.getByRole('button', { name: 'Criar rede' }))
    expect(screen.getByText('Use de 3 a 60 caracteres: letras minúsculas, números e hífen.')).toBeInTheDocument()
    expect(h.createOrganization).not.toHaveBeenCalled()
  })

  it('mostra o motivo da recusa do servidor (endereço em uso)', async () => {
    const user = userEvent.setup()
    h.createOrganization.mockRejectedValue(
      new ApiError(422, 'Este endereço já está em uso por uma barbearia ou rede.', { slug: ['Este endereço já está em uso por uma barbearia ou rede.'] }),
    )
    renderEm('/platform/redes')

    await user.type(await screen.findByLabelText('Nova rede'), 'Rede Centro')
    await user.type(screen.getByLabelText('Endereço da rede'), 'centro')
    await user.click(screen.getByRole('button', { name: 'Criar rede' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Este endereço já está em uso por uma barbearia ou rede.')
    // O que foi digitado fica para corrigir.
    expect(screen.getByLabelText('Nova rede')).toHaveValue('Rede Centro')
  })

  it('erro ao carregar mostra aviso com tentar de novo', async () => {
    const user = userEvent.setup()
    h.listOrganizations.mockRejectedValueOnce(new ApiError(403, 'Acesso restrito a administradores da plataforma.'))
    renderEm('/platform/redes')

    expect(await screen.findByRole('alert')).toHaveTextContent('Acesso restrito a administradores da plataforma.')
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByRole('link', { name: 'Rede Premium' })).toBeInTheDocument()
  })

  it('sem redes mostra o estado vazio', async () => {
    h.listOrganizations.mockResolvedValue([])
    renderEm('/platform/redes')
    expect(await screen.findByText('Nenhuma rede ainda.')).toBeInTheDocument()
  })
})

describe('Redes de barbearias (plataforma) — detalhe', () => {
  it('inclui unidade, troca a matriz e tira unidade da rede com confirmação', async () => {
    const user = userEvent.setup()
    h.addOrganizationUnit.mockResolvedValue(detalhe())
    h.updateOrganization.mockResolvedValue(detalhe())
    h.removeOrganizationUnit.mockResolvedValue(undefined)
    renderEm('/platform/redes/r1')

    expect(await screen.findByText('Matriz')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Buscar barbearia'), 'pre')
    await user.click(await screen.findByRole('button', { name: 'Incluir Premium Bairro' }))
    await waitFor(() => expect(h.addOrganizationUnit).toHaveBeenCalledWith('r1', 'n'))
    // Quem já está na rede não aparece como candidata.
    expect(screen.queryByRole('button', { name: 'Incluir Premium Shopping' })).not.toBeInTheDocument()
    // A matriz não tem ações de troca nem de saída.
    expect(screen.queryByRole('button', { name: 'Tirar Premium Centro da rede' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Tornar Premium Shopping a matriz' }))
    expect(h.updateOrganization).not.toHaveBeenCalled()
    const confirmarMatriz = await screen.findByRole('dialog', { name: 'Trocar a matriz da rede?' })
    await user.click(within(confirmarMatriz).getByRole('button', { name: 'Tornar matriz' }))
    await waitFor(() => expect(h.updateOrganization).toHaveBeenCalledWith('r1', { matrizId: 'f' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Tirar Premium Shopping da rede' }))
    expect(h.removeOrganizationUnit).not.toHaveBeenCalled()
    const dialogo = await screen.findByRole('dialog')
    await user.click(within(dialogo).getByRole('button', { name: 'Tirar da rede' }))
    await waitFor(() => expect(h.removeOrganizationUnit).toHaveBeenCalledWith('r1', 'f'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('recusa ao incluir barbearia de outra rede aparece na tela', async () => {
    const user = userEvent.setup()
    h.addOrganizationUnit.mockRejectedValue(new ApiError(422, 'Esta barbearia já faz parte de outra rede. Tire-a de lá antes.'))
    renderEm('/platform/redes/r1')

    await user.type(await screen.findByLabelText('Buscar barbearia'), 'bai')
    await user.click(await screen.findByRole('button', { name: 'Incluir Premium Bairro' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta barbearia já faz parte de outra rede. Tire-a de lá antes.')
  })

  it('busca só barbearias sem rede e avisa quando não acha', async () => {
    const user = userEvent.setup()
    h.listTenants.mockResolvedValue({ data: [], current_page: 1, last_page: 1, per_page: 8, total: 0 })
    renderEm('/platform/redes/r1')

    await user.type(await screen.findByLabelText('Buscar barbearia'), 'zzz')
    expect(await screen.findByText('Nenhuma barbearia independente encontrada.')).toBeInTheDocument()
    await waitFor(() => expect(h.listTenants).toHaveBeenCalledWith({ busca: 'zzz', semRede: 1, page: 1, perPage: 8 }))
    // Com menos de 2 letras não busca.
    expect(h.listTenants).not.toHaveBeenCalledWith(expect.objectContaining({ busca: 'z' }))
  })

  it('cancelar a troca de matriz não envia nada', async () => {
    const user = userEvent.setup()
    renderEm('/platform/redes/r1')

    await user.click(await screen.findByRole('button', { name: 'Tornar Premium Shopping a matriz' }))
    const dialogo = await screen.findByRole('dialog')
    await user.click(within(dialogo).getByRole('button', { name: 'Voltar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(h.updateOrganization).not.toHaveBeenCalled()
  })

  it('recusa ao trocar matriz fica no diálogo e some ao tentar de novo', async () => {
    const user = userEvent.setup()
    h.updateOrganization
      .mockRejectedValueOnce(new ApiError(422, 'A matriz precisa ser uma unidade desta rede.'))
      .mockResolvedValueOnce(detalhe())
    renderEm('/platform/redes/r1')

    await user.click(await screen.findByRole('button', { name: 'Tornar Premium Shopping a matriz' }))
    const dialogo = await screen.findByRole('dialog')
    await user.click(within(dialogo).getByRole('button', { name: 'Tornar matriz' }))
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('A matriz precisa ser uma unidade desta rede.')

    // Fechar e abrir de novo começa sem o erro anterior.
    await user.click(within(dialogo).getByRole('button', { name: 'Voltar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Tornar Premium Shopping a matriz' }))
    const denovo = await screen.findByRole('dialog')
    expect(within(denovo).queryByRole('alert')).not.toBeInTheDocument()

    await user.click(within(denovo).getByRole('button', { name: 'Tornar matriz' }))
    await waitFor(() => expect(h.updateOrganization).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('rede com uma só unidade permite deixar sem matriz e depois tirar a unidade', async () => {
    const user = userEvent.setup()
    const unica = { id: 'm', nome: 'Premium Centro', subdomain: 'centro', status: 'active', matriz: true }
    h.getOrganization.mockResolvedValue(detalhe({ unidades: 1, unidadesLista: [unica] }))
    h.updateOrganization.mockResolvedValue(detalhe())
    h.removeOrganizationUnit.mockResolvedValue(undefined)
    renderEm('/platform/redes/r1')

    expect(await screen.findByText(/deixe a rede sem matriz e depois tire a unidade/)).toBeInTheDocument()
    // A matriz não sai direto.
    expect(screen.queryByRole('button', { name: 'Tirar Premium Centro da rede' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Deixar a rede sem matriz (Premium Centro)' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Deixar a rede sem matriz?' })
    // Recarregada depois de salvar, a rede vem sem matriz e a unidade pode sair.
    h.getOrganization.mockResolvedValue(detalhe({ unidades: 1, matrizId: null, matrizNome: null, unidadesLista: [{ ...unica, matriz: false }] }))
    await user.click(within(dialogo).getByRole('button', { name: 'Deixar sem matriz' }))
    await waitFor(() => expect(h.updateOrganization).toHaveBeenCalledWith('r1', { matrizId: null }))

    await user.click(await screen.findByRole('button', { name: 'Tirar Premium Centro da rede' }))
    const tirar = await screen.findByRole('dialog', { name: 'Tirar unidade da rede?' })
    await user.click(within(tirar).getByRole('button', { name: 'Tirar da rede' }))
    await waitFor(() => expect(h.removeOrganizationUnit).toHaveBeenCalledWith('r1', 'm'))
  })

  it('com mais de uma unidade a matriz não oferece deixar sem matriz', async () => {
    renderEm('/platform/redes/r1')
    expect(await screen.findByText('Matriz')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Deixar a rede sem matriz/ })).not.toBeInTheDocument()
    expect(screen.getByText(/escolha outra matriz antes/)).toBeInTheDocument()
  })

  it('recusa ao tirar unidade fica no diálogo, que continua aberto', async () => {
    const user = userEvent.setup()
    h.removeOrganizationUnit.mockRejectedValue(new ApiError(422, 'Esta unidade tem cobrança coberta pela matriz.'))
    renderEm('/platform/redes/r1')

    await user.click(await screen.findByRole('button', { name: 'Tirar Premium Shopping da rede' }))
    const dialogo = await screen.findByRole('dialog')
    await user.click(within(dialogo).getByRole('button', { name: 'Tirar da rede' }))

    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Esta unidade tem cobrança coberta pela matriz.')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('desativar exige confirmação; reativar é direto', async () => {
    const user = userEvent.setup()
    h.updateOrganization.mockResolvedValue(detalhe({ status: 'disabled' }))
    renderEm('/platform/redes/r1')

    // A confirmação informa o efeito sobre a troca entre unidades.
    expect(await screen.findByText(/Desativar a rede encerra os acessos de troca entre unidades/)).toBeInTheDocument()
    expect(screen.queryByText(/desliga os recursos/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Desativar rede' }))
    expect(h.updateOrganization).not.toHaveBeenCalled()
    const dialogo = await screen.findByRole('dialog')
    expect(within(dialogo).getByText(/A operação e a cobrança das unidades continuam independentes/)).toBeInTheDocument()
    await user.click(within(dialogo).getByRole('button', { name: 'Desativar rede' }))
    await waitFor(() => expect(h.updateOrganization).toHaveBeenCalledWith('r1', { status: 'disabled' }))
  })

  it('rede desativada mostra reativar', async () => {
    const user = userEvent.setup()
    h.getOrganization.mockResolvedValue(detalhe({ status: 'disabled' }))
    h.updateOrganization.mockResolvedValue(detalhe())
    renderEm('/platform/redes/r1')

    expect(await screen.findByText(/desativada/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reativar rede' }))
    await waitFor(() => expect(h.updateOrganization).toHaveBeenCalledWith('r1', { status: 'active' }))
  })

  it('salva nome e libera o endereço (null) só com o que mudou', async () => {
    const user = userEvent.setup()
    h.updateOrganization.mockResolvedValue(detalhe())
    renderEm('/platform/redes/r1')

    const salvar = await screen.findByRole('button', { name: 'Salvar dados' })
    expect(salvar).toBeDisabled()

    await user.clear(screen.getByLabelText('Endereço da rede'))
    await user.click(salvar)
    await waitFor(() => expect(h.updateOrganization).toHaveBeenCalledWith('r1', { slug: null }))
  })

  it('recusa ao salvar endereço aparece no formulário', async () => {
    const user = userEvent.setup()
    h.updateOrganization.mockRejectedValue(new ApiError(422, 'Este subdomínio é reservado e não pode ser utilizado.'))
    renderEm('/platform/redes/r1')

    const endereco = await screen.findByLabelText('Endereço da rede')
    await user.clear(endereco)
    await user.type(endereco, 'admin')
    await user.click(screen.getByRole('button', { name: 'Salvar dados' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Este subdomínio é reservado e não pode ser utilizado.')
    expect(h.updateOrganization).toHaveBeenCalledWith('r1', { slug: 'admin' })
  })

  it('rede inexistente mostra aviso e caminho de volta', async () => {
    h.getOrganization.mockRejectedValue(new ApiError(404, ''))
    renderEm('/platform/redes/nao-existe')

    expect(await screen.findByRole('alert')).toHaveTextContent('Não encontramos o que você procura.')
    expect(screen.getByRole('link', { name: '← Voltar para redes' })).toHaveAttribute('href', '/platform/redes')
  })

  it('a matriz passa a pagar uma filial só depois de confirmar', async () => {
    const user = userEvent.setup()
    h.getOrganization.mockResolvedValue(detalhe({
      unidadesLista: [
        { id: 'm', nome: 'Premium Centro', subdomain: 'centro', status: 'active', matriz: true, coberta: false, assinaturaPropria: 'active' },
        { id: 'f', nome: 'Premium Shopping', subdomain: 'shopping', status: 'active', matriz: false, coberta: false, assinaturaPropria: 'active' },
      ],
    }))
    h.setUnitCoverage.mockResolvedValue(detalhe())
    renderEm('/platform/redes/r1')

    // A matriz não tem a ação (ela paga a própria assinatura).
    expect(await screen.findByRole('button', { name: 'A matriz paga Premium Shopping' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'A matriz paga Premium Centro' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'A matriz paga Premium Shopping' }))
    const dialogo = await screen.findByRole('dialog', { name: 'A matriz vai pagar esta unidade?' })
    expect(dialogo).toHaveTextContent('A assinatura própria dela será encerrada')
    expect(h.setUnitCoverage).not.toHaveBeenCalled()
    await user.click(within(dialogo).getByRole('button', { name: 'Matriz paga' }))
    await waitFor(() => expect(h.setUnitCoverage).toHaveBeenCalledWith('r1', 'f', { cobrir: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('deixar de cobrir exige escolher o plano da unidade', async () => {
    const user = userEvent.setup()
    h.getOrganization.mockResolvedValue(detalhe({
      unidadesLista: [
        { id: 'm', nome: 'Premium Centro', subdomain: 'centro', status: 'active', matriz: true, coberta: false },
        { id: 'f', nome: 'Premium Shopping', subdomain: 'shopping', status: 'active', matriz: false, coberta: true, assinaturaPropria: null },
      ],
    }))
    h.setUnitCoverage.mockResolvedValue(detalhe())
    renderEm('/platform/redes/r1')

    expect(await screen.findByText('Paga pela matriz')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Deixar de cobrir Premium Shopping' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Deixar de cobrir esta unidade?' })
    await user.click(within(dialogo).getByRole('button', { name: 'Deixar de cobrir' }))
    expect(h.setUnitCoverage).not.toHaveBeenCalled()

    await user.click(within(dialogo).getByRole('combobox'))
    // Plano inativo não aparece.
    expect(screen.queryByRole('option', { name: 'Plano antigo' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('option', { name: 'Basico' }))
    await user.click(within(dialogo).getByRole('button', { name: 'Deixar de cobrir' }))
    await waitFor(() => expect(h.setUnitCoverage).toHaveBeenCalledWith('r1', 'f', { cobrir: false, saasPlanId: 'b' }))
  })

  it('recusa da cobertura fica no diálogo', async () => {
    const user = userEvent.setup()
    h.setUnitCoverage.mockRejectedValue(new ApiError(422, 'A matriz precisa ter uma assinatura da plataforma em dia para pagar as filiais.', {}))
    renderEm('/platform/redes/r1')

    await user.click(await screen.findByRole('button', { name: 'A matriz paga Premium Shopping' }))
    const dialogo = await screen.findByRole('dialog')
    await user.click(within(dialogo).getByRole('button', { name: 'Matriz paga' }))
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('A matriz precisa ter uma assinatura da plataforma em dia')
  })
})
