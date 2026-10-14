import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Agendamento } from '@/types/domain'
import { AvisoAtendimentoAgora } from './AvisoAtendimentoAgora'
import { atendimentoAgora } from './atendimentoAgora'

const h = vi.hoisted(() => ({ agendamentos: [] as Agendamento[], barbeiroId: 'b1' as string | null, navigate: vi.fn() }))

vi.mock('./api', () => ({ useAgendamentos: () => ({ data: h.agendamentos }) }))
vi.mock('@/store/auth-store', () => ({
  useAuthStore: (sel: (s: { admin: { barbeiroId: string | null } }) => unknown) => sel({ admin: { barbeiroId: h.barbeiroId } }),
}))
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => h.navigate }))

const ag = (over: Partial<Agendamento>): Agendamento => ({
  id: 'a1', clienteId: 'c1', clienteNome: 'Thiago Prado', servicoId: 's1', servicoNome: 'Corte', barbeiroId: 'b1',
  data: '2026-10-13', inicioMin: 600, duracaoMin: 45, status: 'confirmado', pago: false, assinante: false, ...over,
})

function abrir() {
  return render(
    <MemoryRouter>
      <AvisoAtendimentoAgora />
    </MemoryRouter>,
  )
}

describe('aviso de atendimento agora (profissional)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 13, 10, 15))
    sessionStorage.clear()
    h.barbeiroId = 'b1'
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('escolhe o atendimento do profissional que está acontecendo ou começa em até 10 min', () => {
    const lista = [ag({ id: 'outro', barbeiroId: 'b2' }), ag({ id: 'cancelado', status: 'cancelado' }), ag({ id: 'depois', inicioMin: 700 }), ag({})]
    expect(atendimentoAgora(lista, 'b1', 615)?.id).toBe('a1')
    expect(atendimentoAgora(lista, 'b1', 690)?.id).toBe('depois')
    expect(atendimentoAgora(lista, 'b1', 760)).toBeNull()
  })

  it('ao abrir o app mostra o atendimento de agora e leva à agenda', () => {
    h.agendamentos = [ag({})]
    abrir()

    expect(screen.getByRole('dialog', { name: /Você tem um atendimento agora/ })).toBeInTheDocument()
    expect(screen.getByText('Thiago Prado')).toBeInTheDocument()
    expect(screen.getByText('10h às 10h45')).toBeInTheDocument()

    act(() => screen.getByRole('button', { name: 'Ver na agenda' }).click())
    expect(h.navigate).toHaveBeenCalledWith('/admin/agenda?data=2026-10-13&agendamento=a1')
  })

  it('avisa uma vez por atendimento na mesma sessão do app', () => {
    h.agendamentos = [ag({})]
    const { unmount } = abrir()
    act(() => screen.getByRole('button', { name: 'Fechar' }).click())
    unmount()

    abrir()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('atendimento que começa logo: avisa quantos minutos faltam', () => {
    h.agendamentos = [ag({ inicioMin: 620 })]
    abrir()
    expect(screen.getByRole('dialog', { name: /começa em 5 min/ })).toBeInTheDocument()
  })

  it('quem não é profissional não recebe aviso', () => {
    h.barbeiroId = null
    h.agendamentos = [ag({})]
    abrir()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
