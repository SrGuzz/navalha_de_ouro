import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { relatoriosClientesDeExemplo } from '@/mocks/relatoriosClientes'
import type { RelatorioClientesId } from './api'
import { RelatoriosClientes } from './RelatoriosClientes'

const h = vi.hoisted(() => ({ registrar: vi.fn(), pedidos: [] as string[] }))

vi.mock('./api', () => ({
  useRelatorioClientes: (id: RelatorioClientesId) => {
    h.pedidos.push(id)
    return { data: relatoriosClientesDeExemplo()[id], isLoading: false, isError: false, error: null, refetch: vi.fn() }
  },
  useRegistrarContato: () => ({ mutate: h.registrar, isPending: false }),
}))
vi.mock('@/features/configuracoes/api', () => ({ useBarbearia: () => ({ data: { nome: 'Navalha de Ouro' } }) }))
// Os gráficos não desenham no jsdom (sem tamanho); os testes olham os números.
vi.mock('recharts', () => {
  const Nada = () => null
  return { ResponsiveContainer: Nada, BarChart: Nada, Bar: Nada, AreaChart: Nada, Area: Nada, CartesianGrid: Nada, Tooltip: Nada, XAxis: Nada, YAxis: Nada, ReferenceDot: Nada }
})

function abrir(props: Partial<Parameters<typeof RelatoriosClientes>[0]> = {}) {
  const onCsv = vi.fn()
  render(
    <MemoryRouter>
      <RelatoriosClientes de="2026-10-01" ate="2026-10-31" bloqueado={false} onCsv={onCsv} {...props} />
    </MemoryRouter>,
  )
  return { onCsv, user: userEvent.setup() }
}

const aba = (nome: string) => within(screen.getByRole('navigation', { name: 'Relatórios de clientes' })).getByRole('button', { name: nome })

describe('Relatórios › Clientes', () => {
  beforeEach(() => {
    h.pedidos = []
    try {
      localStorage.clear()
    } catch {
      // sem armazenamento no ambiente de teste
    }
  })
  afterEach(() => vi.clearAllMocks())

  it('abre no Panorama com a carteira e informa o CSV da aba', () => {
    const { onCsv } = abrir()

    expect(aba('Panorama')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Clientes ativos (90 dias)')).toBeInTheDocument()
    expect(screen.getByText('412')).toBeInTheDocument()
    expect(screen.getByText('Situação da carteira')).toBeInTheDocument()
    expect(onCsv).toHaveBeenLastCalledWith(expect.objectContaining({ nome: 'clientes-panorama', cabecalho: expect.arrayContaining(['Mês', 'Novos']) }))
    expect(h.pedidos).toEqual(['panorama'])
  })

  it('"Ver quem chamar" leva à lista Chame de volta e lembra a aba', async () => {
    const { user } = abrir()
    await user.click(screen.getByRole('button', { name: 'Ver quem chamar →' }))

    expect(aba('Chame de volta')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Lista para chamar')).toBeInTheDocument()
    expect(localStorage.getItem('navalha-relatorios-clientes-aba')).toBe('chame')
  })

  it('Chame de volta: WhatsApp com mensagem pronta registra o contato; "Já chamei" também', async () => {
    const { user } = abrir()
    await user.click(aba('Chame de volta'))

    const whatsapp = screen.getByRole('link', { name: 'Chamar Bruno Sales no WhatsApp' })
    const href = decodeURIComponent(whatsapp.getAttribute('href') ?? '')
    expect(href).toContain('https://api.whatsapp.com/send?phone=5511981234410')
    expect(href).toContain('Oi, Bruno! Sentimos sua falta aqui na Navalha de Ouro')
    expect(href).toContain('corte degradê com o Diego')

    await user.click(whatsapp)
    expect(h.registrar).toHaveBeenCalledWith({ clienteId: 'c5', canal: 'whatsapp' }, expect.anything())
    await user.click(screen.getByRole('button', { name: 'Marcar Marcos Vidal como chamado' }))
    expect(h.registrar).toHaveBeenCalledWith({ clienteId: 'c9', canal: 'telefone' }, expect.anything())
  })

  it('Chame de volta: filtros por grupo e mensagem editável', async () => {
    const { user, onCsv } = abrir()
    await user.click(aba('Chame de volta'))

    // "Para chamar" = atrasados + em risco.
    expect(screen.queryByText('Otávio Lima')).toBeNull()
    await user.click(screen.getByRole('button', { name: /Sumiram \(90\+ dias\)/ }))
    expect(screen.getByText('Otávio Lima')).toBeInTheDocument()
    expect(screen.queryByText('Bruno Sales')).toBeNull()
    expect(onCsv).toHaveBeenLastCalledWith(expect.objectContaining({ nome: 'clientes-chame-de-volta-sumiram' }))

    await user.click(screen.getByRole('button', { name: /Editar texto/ }))
    const campo = screen.getByLabelText('Texto da mensagem')
    await user.clear(campo)
    await user.type(campo, 'E aí, {{nome}?') // {{ digita uma chave literal
    expect(decodeURIComponent(screen.getByRole('link', { name: 'Chamar Otávio Lima no WhatsApp' }).getAttribute('href') ?? '')).toContain('text=E aí, Otávio?')
  })

  it('todas as abas abrem com o conteúdo do relatório', async () => {
    const { user } = abrir()
    const esperado: [string, string][] = [
      ['Retenção', 'Retorno por mês da primeira visita'],
      ['Melhores clientes', 'Ranking do período'],
      ['Segmentos', 'Campeões: quem está aqui'],
      ['Preferências', 'Carteira por profissional'],
      ['Faltas e cancelamentos', 'Clientes com mais ocorrências'],
      ['Assinantes', 'Atenção agora'],
      ['Fidelidade e créditos', 'Perto do brinde'],
      ['Satisfação', 'Avaliações baixas para responder'],
      ['Lista de espera', 'Esperando vaga'],
      ['Cadastro', 'Possíveis duplicados'],
    ]
    for (const [nome, titulo] of esperado) {
      await user.click(aba(nome))
      expect(screen.getByRole('heading', { name: titulo })).toBeInTheDocument()
    }
  })

  it('prepara o CSV do ranking de clientes para o exportador compartilhado', async () => {
    const { user, onCsv } = abrir()
    await user.click(aba('Melhores clientes'))

    expect(onCsv).toHaveBeenLastCalledWith(expect.objectContaining({
      nome: 'clientes-melhores',
      cabecalho: expect.arrayContaining(['Cliente']),
      linhas: expect.any(Array),
    }))
  })

  it('Segmentos: escolher um grupo mostra quem está nele', async () => {
    const { user } = abrir()
    await user.click(aba('Segmentos'))
    await user.click(screen.getByRole('radio', { name: /Em risco/ }))

    expect(screen.getByRole('heading', { name: 'Em risco: quem está aqui' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Bruno Sales/ })).toHaveAttribute('href', '/admin/clientes/c5')
  })

  it('sem o recurso no plano: explica e não busca nada', () => {
    abrir({ bloqueado: true })

    expect(screen.getByText('Relatórios de clientes')).toBeInTheDocument()
    expect(screen.getByText(/altere o plano da barbearia para liberar/)).toBeInTheDocument()
    expect(h.pedidos).toHaveLength(0)
  })
})
