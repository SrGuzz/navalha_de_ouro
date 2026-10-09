import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { EntrarListaEspera } from './EntrarListaEspera'
import { ListaEsperaSheet } from './ListaEsperaSheet'
import type { PedidoEspera } from './api'

const h = vi.hoisted(() => ({
  pedidos: [] as unknown[],
  entrar: vi.fn(),
  sair: vi.fn(),
  atualizar: vi.fn(),
}))

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  useListaEspera: () => ({ data: h.pedidos, isLoading: false }),
  useEntrarListaEspera: () => ({ mutate: h.entrar, isPending: false }),
  useSairListaEspera: () => ({ mutate: h.sair, isPending: false }),
  useAtualizarListaEspera: () => ({ mutate: h.atualizar, isPending: false }),
}))
vi.mock('@/features/clientes/api', () => ({ useClientes: () => ({ data: [{ id: 'c1', nome: 'Ana Souza', telefone: '(11) 91111-1111' }] }) }))
vi.mock('@/features/catalogo/api', () => ({
  useServicos: () => ({ data: [{ id: 's1', nome: 'Corte', ativo: true }] }),
  useBarbeiros: () => ({ data: [{ id: 'b1', nome: 'Rafael', ativo: true }] }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function pedido(over: Partial<PedidoEspera> = {}): PedidoEspera {
  return {
    id: 'w1', clienteId: 'c1', clienteNome: 'Ana Souza', clienteTelefone: '(11) 91111-1111', servicoId: 's1',
    servicoNome: 'Corte', duracaoMin: 30, barbeiroId: null, barbeiroNome: null, data: '2026-07-07', periodo: 'manha',
    observacao: null, status: 'aguardando', avisadoEm: null, criadoEm: null, ...over,
  }
}

describe('Lista de espera — cliente', () => {
  afterEach(() => {
    h.pedidos = []
    vi.clearAllMocks()
  })

  it('sem horário no dia, convida e entra com o período escolhido', () => {
    render(<EntrarListaEspera data="2026-07-07" servicoId="s1" barbeiroId="any" semHorario />)
    expect(screen.getByText('Nenhum horário livre neste dia.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /entrar na lista de espera/i }))
    fireEvent.click(screen.getByRole('radio', { name: /tarde/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))

    expect(h.entrar).toHaveBeenCalledWith(
      { data: '2026-07-07', servicoId: 's1', barbeiroId: null, periodo: 'tarde' },
      expect.anything(),
    )
  })

  it('com horários livres, oferece só um link discreto', () => {
    render(<EntrarListaEspera data="2026-07-07" servicoId="s1" barbeiroId="b1" semHorario={false} />)
    expect(screen.queryByText('Nenhum horário livre neste dia.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /nenhum horário bom/i })).toBeInTheDocument()
  })

  it('já na lista do dia: mostra o aviso e permite sair', () => {
    h.pedidos = [pedido({ clienteNome: null, clienteTelefone: null })]
    render(<EntrarListaEspera data="2026-07-07" servicoId="s1" barbeiroId="b1" semHorario />)
    expect(screen.getByRole('status')).toHaveTextContent(/você está na lista de espera/i)

    fireEvent.click(screen.getByRole('button', { name: 'Sair da lista' }))
    expect(h.sair).toHaveBeenCalledWith('w1', expect.anything())
  })
})

describe('Lista de espera — agenda da equipe', () => {
  afterEach(() => {
    h.pedidos = []
    vi.clearAllMocks()
  })

  it('lista os pedidos do dia com contato e ações', () => {
    h.pedidos = [pedido(), pedido({ id: 'w2', clienteNome: 'Bruno', status: 'avisado', clienteTelefone: null })]
    render(<ListaEsperaSheet data="2026-07-07" open onOpenChange={() => {}} />)

    const itens = screen.getAllByRole('listitem')
    expect(itens).toHaveLength(2)
    expect(itens[0]).toHaveTextContent('1. Ana Souza')
    expect(itens[0]).toHaveTextContent('Corte · Qualquer profissional · Manhã (até 12h)')
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/5511911111111')
    expect(itens[1]).toHaveTextContent('Avisado')

    fireEvent.click(screen.getAllByRole('button', { name: 'Atendido' })[0])
    expect(h.atualizar).toHaveBeenCalledWith({ id: 'w1', status: 'atendido' }, expect.anything())
    fireEvent.click(screen.getAllByRole('button', { name: 'Remover' })[1])
    expect(h.atualizar).toHaveBeenCalledWith({ id: 'w2', status: 'cancelado' }, expect.anything())
  })

  it('inclui um cliente pelo balcão', () => {
    render(<ListaEsperaSheet data="2026-07-07" open onOpenChange={() => {}} />)
    expect(screen.getByText('Ninguém na lista de espera deste dia.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '+ Incluir cliente' }))
    fireEvent.click(screen.getByRole('button', { name: 'Incluir' }))
    expect(h.entrar).not.toHaveBeenCalled() // cliente obrigatório

    fireEvent.change(screen.getByLabelText('Profissional'), { target: { value: 'b1' } })
    fireEvent.click(screen.getByText('Buscar por nome…'))
    fireEvent.click(screen.getByText('Ana Souza'))
    fireEvent.click(screen.getByRole('button', { name: 'Incluir' }))
    expect(h.entrar).toHaveBeenCalledWith(
      { clienteId: 'c1', data: '2026-07-07', servicoId: null, barbeiroId: 'b1', periodo: 'qualquer' },
      expect.anything(),
    )
  })
})
