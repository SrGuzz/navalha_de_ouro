import {beforeEach, describe, expect, it, vi} from 'vitest'
import {render, screen, waitFor} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {MemoryRouter} from 'react-router-dom'
import {AppointmentSidePanel} from './AppointmentSidePanel'
import {RescheduleAppointmentDialog} from './RescheduleAppointmentDialog'
import {seedAuthState} from '@/test/auth-fixture'
import type {Agendamento} from '@/types/domain'

const h = vi.hoisted(() => ({mutate: vi.fn(), canUse: true, fetching: false, closed: vi.fn()}))
vi.mock('sonner', () => ({toast: {success: vi.fn()}}))
vi.mock('@/features/clientes/api', () => ({useCliente: () => ({data: {nome: 'Cliente QA'}})}))
vi.mock('@/features/catalogo/api', () => ({useBarbeiros: () => ({data: [{id: 'joao', nome: 'João', ativo: true}, {id: 'pedro', nome: 'Pedro', ativo: true}], isLoading: false, isError: false}), useServicos: () => ({data: []})}))
vi.mock('@/features/configuracoes/api', () => ({useBarbearia: () => ({data: {regras: {allowReschedule: true}}})}))
vi.mock('@/features/assinaturas/api', () => ({useMembershipBenefit: () => ({data: {canUse: h.canUse, remaining: 2, message: h.canUse ? null : 'Cota deste profissional esgotada.'}, isFetching: h.fetching, isPending: false, refetch: vi.fn()})}))
vi.mock('./api', () => ({useUpdateAgendamento: () => ({mutate: h.mutate, isPending: false}), useAppointmentRescheduleHistory: () => ({data: []})}))

const appointment: Agendamento = {id: 'a', clienteId: 'c', clienteNome: 'Cliente QA', servicoId: 's', servicoNome: 'Corte', barbeiroId: 'joao', data: '2026-11-10', inicioMin: 600, duracaoMin: 30, status: 'confirmado', pago: false, assinante: true, formaPagamento: 'plano'}
beforeEach(() => {h.mutate.mockReset(); h.closed.mockReset(); h.canUse = true; h.fetching = false; seedAuthState({adminToken: 'qa', admin: {id: 1, nome: 'Gerente QA', email: 'qa@example.test', perfil: 'gerente'}})})

describe('Reagendamento pela equipe com cotas', () => {
  it('abre edição real e envia novo profissional sem criar outro agendamento', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><AppointmentSidePanel agendamento={appointment} onClose={h.closed} /></MemoryRouter>)
    await user.click(screen.getByRole('button', {name: 'Reagendar'}))
    expect(await screen.findByRole('heading', {name: 'Reagendar atendimento'})).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Profissional do atendimento'), 'pedro')
    await user.click(screen.getByRole('button', {name: 'Salvar reagendamento'}))
    await waitFor(() => expect(h.mutate).toHaveBeenCalledWith({id: 'a', patch: {barbeiroId: 'pedro', data: '2026-11-10', inicioMin: 600}}, expect.anything()))
  })
  it('não salva nem cobra quando a cota do profissional está esgotada', async () => {
    h.canUse = false
    render(<RescheduleAppointmentDialog agendamento={appointment} onClose={h.closed} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Cota deste profissional esgotada.')
    expect(screen.getByRole('button', {name: 'Salvar reagendamento'})).toBeDisabled()
    expect(h.mutate).not.toHaveBeenCalled()
  })
  it('não usa a cobertura anterior durante a reconsulta', () => {
    h.fetching = true
    render(<RescheduleAppointmentDialog agendamento={appointment} onClose={h.closed} />)
    expect(screen.getByRole('status')).toHaveTextContent('Verificando cobertura')
    expect(screen.getByRole('button', {name: 'Salvar reagendamento'})).toBeDisabled()
  })
  it('perfil barbeiro não oferece outro profissional para transferir', () => {
    seedAuthState({adminToken: 'qa', admin: {id: 1, nome: 'João', email: 'qa@example.test', perfil: 'barbeiro', barbeiroId: 'joao'}})
    render(<RescheduleAppointmentDialog agendamento={appointment} onClose={h.closed} />)
    expect(screen.getByRole('option', {name: 'João'})).toBeInTheDocument()
    expect(screen.queryByRole('option', {name: 'Pedro'})).not.toBeInTheDocument()
  })
})
