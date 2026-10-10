import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { useAuthStore } from '@/store/auth-store'
import { useSessionStore } from '@/store/session-store'
import { EquipePage } from './EquipePage'

const h = vi.hoisted(() => ({ comissoes: null as unknown }))

const barbeiro = (id: string, nome: string) => ({
  id, nome, iniciais: 'XX', cor: '#000', especialidades: '', notaMedia: 4.8, avaliacoes: 12, horario: 'Ter–Sáb',
  diasTrabalho: [2, 3, 4, 5, 6], inicioMin: 540, fimMin: 1140, ativo: true,
})

vi.mock('./comissoes-api', () => ({ useComissoes: () => ({ data: h.comissoes, isLoading: false, isError: false }) }))
vi.mock('@/features/catalogo/api', () => ({
  useBarbeiros: () => ({ data: [barbeiro('b1', 'Ana Lima'), barbeiro('b2', 'Bruno Reis')] }),
  useBarbeirosTodos: () => ({ data: [barbeiro('b1', 'Ana Lima'), barbeiro('b2', 'Bruno Reis')] }),
}))
vi.mock('./FolgasSection', () => ({ FolgasSection: () => null }))
vi.mock('./BarbeiroDialog', () => ({ BarbeiroDialog: () => null }))

describe('EquipePage — comissões reais', () => {
  afterEach(() => {
    h.comissoes = null
    useAuthStore.setState({ admin: null })
  })

  it('barbeiro vê a própria comissão, identificado pelo login (não pelo nome da demo)', () => {
    useSessionStore.setState({ perfil: 'barbeiro' })
    useAuthStore.setState({ adminToken: 't', admin: { id: 9, nome: 'Bruno Reis', email: 'b@x.com', perfil: 'barbeiro', barbeiroId: 'b2' } })
    h.comissoes = {
      periodo: { de: '2026-10-01', ate: '2026-10-09' },
      barbeiros: [{ barbeiroId: 'b2', nome: 'Bruno Reis', atendimentos: 5, avulso: 250, assinatura: 0, percentual: 40, total: 100 }],
    }
    render(<EquipePage />)

    expect(screen.getByText('Bruno Reis · comissões do mês até hoje')).toBeInTheDocument()
    expect(screen.getAllByText('R$ 100,00').length).toBeGreaterThan(0)
    expect(screen.getByText('01/10 — 09/10')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Fechar período' })).toBeNull()
  })

  it('login de barbeiro sem profissional vinculado recebe a orientação', () => {
    useSessionStore.setState({ perfil: 'barbeiro' })
    useAuthStore.setState({ adminToken: 't', admin: { id: 9, nome: 'Novo', email: 'n@x.com', perfil: 'barbeiro', barbeiroId: null } })
    h.comissoes = { periodo: { de: '2026-10-01', ate: '2026-10-09' }, barbeiros: [] }
    render(<EquipePage />)

    expect(screen.getByRole('status')).toHaveTextContent(/não está ligado a um profissional/)
  })

  it('dono vê a equipe toda com o % efetivo', () => {
    useSessionStore.setState({ perfil: 'dono' })
    h.comissoes = {
      periodo: { de: '2026-10-01', ate: '2026-10-09' },
      barbeiros: [
        { barbeiroId: 'b1', nome: 'Ana Lima', atendimentos: 2, avulso: 130, assinatura: 0, percentual: 42.3, total: 55 },
        { barbeiroId: 'b2', nome: 'Bruno Reis', atendimentos: 0, avulso: 0, assinatura: 0, percentual: 0, total: 0 },
      ],
    }
    render(<EquipePage />)

    expect(screen.getByText('42,3%')).toBeInTheDocument()
    expect(screen.getByText('R$ 55,00')).toBeInTheDocument()
  })
})
