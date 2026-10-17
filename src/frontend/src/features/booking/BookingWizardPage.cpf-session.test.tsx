import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/lib/query-client'
import { authSnapshot, useAuthStore } from '@/store/auth-store'
import { BookingWizardPage } from './BookingWizardPage'
import { useBookingStore } from './store'
import type { Cliente } from '@/types/domain'

const cliente: Cliente = { id: 'c1', nome: 'Cliente', telefone: '(11) 90000-0000', email: 'c@test.com', clienteDesde: '2023-01-01', visitas: 0, faltas: 0, fidelidadeSelos: 0, creditos: 0 }
const json = (body: unknown) => new Response(JSON.stringify(body), {headers: {'Content-Type': 'application/json'}})

beforeEach(async () => {
  queryClient.clear(); useBookingStore.getState().reset()
  window.history.replaceState(null, '', '/agendar')
  await useAuthStore.getState().setCliente('cliente-atual', cliente)
})
afterEach(() => { queryClient.clear(); vi.unstubAllGlobals() })

it('salvar CPF da mesma pessoa preserva escolhas com listener global e cria o agendamento PIX', async () => {
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const endpoint = new URL(path, 'http://localhost').pathname
    if (endpoint === '/api/servicos') return json([{id: 's1', nome: 'Corte', duracaoMin: 30, preco: 50, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false}])
    if (endpoint === '/api/barbeiros') return json([{id: 'b1', nome: 'Bruno', iniciais: 'BR', cor: '#000', especialidades: 'Corte', notaMedia: 4.9, avaliacoes: 10, horario: '', diasTrabalho: [0, 1, 2, 3, 4, 5, 6], inicioMin: 540, fimMin: 1140, ativo: true}])
    if (endpoint === '/api/barbearia') return json({id: 'x', nome: 'Teste', horarios: Array.from({length: 7}, () => ({aberto: true, inicioMin: 540, fimMin: 1140})), regras: {allowNoPreference: true, allowReschedule: true, allowCancellation: true, cancellationLimitHours: 2, cancelamentoTardio: 'bloquear', whatsappAtivo: false}})
    if (endpoint === '/api/pagamentos/metodos') return json({pix: true, cartao: false, local: true})
    if (endpoint === '/api/assinatura/beneficio') return json({isSubscriber: false, canUse: false})
    if (endpoint === '/api/agendamentos/disponibilidade') return json({slots: Array.from({length: 20}, (_, i) => ({hora: `${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, inicioMin: 540 + i * 30}))})
    if (endpoint === '/api/auth/cliente/me') return json({...cliente, cpf: '11144477735'})
    if (endpoint === '/api/agendamentos' && init?.method === 'POST') return json({...JSON.parse(init.body as string), id: 'agendamento-criado'})
    if (endpoint === '/api/agendamentos') return json([])
    throw new Error(`Unexpected endpoint ${endpoint}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/agendar']}><Routes><Route path="/agendar" element={<BookingWizardPage />} /><Route path="/agendar/pix" element={<div>COBRANÇA PIX</div>} /></Routes></MemoryRouter></QueryClientProvider>)
  await user.click(await screen.findByText('Corte'))
  await user.click(screen.getByRole('button', {name: 'Continuar'}))
  await screen.findByText('Data e horário')
  const slots = screen.getAllByRole('button').filter((b) => /^\d{1,2}:\d{2}$/.test((b.textContent ?? '').trim()) && !(b as HTMLButtonElement).disabled)
  await user.click(slots[0])
  await user.click(screen.getByRole('button', {name: 'Continuar'}))
  await user.type(await screen.findByLabelText('CPF para gerar o PIX'), '11144477735')
  const choices = useBookingStore.getState()
  const revision = authSnapshot('cliente').revision
  await user.click(await screen.findByRole('button', {name: /Pagar agora com PIX/}))
  expect(await screen.findByText('COBRANÇA PIX')).toBeInTheDocument()
  await waitFor(() => expect(useAuthStore.getState().cliente?.cpf).toBe('11144477735'))
  expect(authSnapshot('cliente').revision).toBe(revision)
  expect(useBookingStore.getState()).toMatchObject({servicoId: choices.servicoId, barbeiroId: choices.barbeiroId, dia: choices.dia, horario: choices.horario, formaPagamento: 'pix', agendamentoCriadoId: 'agendamento-criado'})
  const creates = fetch.mock.calls.filter(([path, init]) => path === '/api/agendamentos' && init?.method === 'POST')
  expect(creates).toHaveLength(1)
  expect(JSON.parse(creates[0][1]!.body as string)).toMatchObject({clienteId: cliente.id, servicoId: choices.servicoId, barbeiroId: choices.barbeiroId, data: choices.dia, formaPagamento: 'pix'})
})
