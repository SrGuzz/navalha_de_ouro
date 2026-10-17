import { beforeEach, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { seedAuthState } from '@/test/auth-fixture'
import { LoginGestores } from './LoginGestores'
import type { OrganizationDetail } from './api'

const org: OrganizationDetail = {id: 'r', nome: 'Rede', slug: 'rede', status: 'active', matrizId: 'a', matrizNome: 'Centro', unidades: 2, unidadesLista: [{id: 'a', nome: 'Centro', subdomain: 'a', status: 'active', matriz: true}, {id: 'b', nome: 'Sul', subdomain: 'b', status: 'active', matriz: false}]}
const fetchMock = vi.fn()
const json = (value: unknown) => new Response(JSON.stringify(value), {headers: {'Content-Type': 'application/json'}})
const binding = {id: 'v', tenantId: 'a', tenantNome: 'Centro', userId: '1', nome: 'Gestor Local', email: 'g@test.com', perfil: 'dono', ativo: true, elegivel: true, motivo: null, evidencia: 'Autorização verificada', concedidoPor: 1, concedidoEm: '2026-10-16', revogadoEm: null, revogadoPor: null}
beforeEach(() => {
  seedAuthState({platformToken: 'p', platform: {id: 1, nome: 'AW Code', email: 'p@test.com', tipo: 'platform_admin'}})
  window.history.replaceState(null, '', '/platform/redes/r')
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (path: string, options?: RequestInit) => {
    if (options?.method === 'POST') return json({...binding, id: 'new'})
    if (options?.method === 'DELETE') return new Response(null, {status: 204})
    if (path.includes('/usuarios?')) return json({usuarios: [{id: '2', nome: 'Gerente Sul', email: 'g@test.com', perfil: 'gerente', ativo: true, elegivel: true, motivo: null, gestorId: null, vinculoId: null}, {id: '3', nome: 'Desativado', email: 'x@test.com', perfil: 'dono', ativo: false, elegivel: false, motivo: 'Conta desativada', gestorId: null, vinculoId: null}]})
    return json({gestores: [{id: 'g', nome: 'Gestor da rede', vinculos: [binding, {...binding, id: 'old', revogadoEm: '2026-10-15', revogadoPor: 8}], sessoes: [{id: 's', expiraEm: '2026-10-17', revogadoEm: '2026-10-16', motivo: 'Logout'}]}]})
  })
})
function show() { render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><LoginGestores org={org} /></QueryClientProvider>) }

it('seleciona conta existente e exige prova, checkbox e confirmação antes de vincular', async () => {
  const user = userEvent.setup(); show()
  await user.selectOptions(await screen.findByLabelText('Gestor'), 'g')
  await user.selectOptions(screen.getByLabelText('Unidade do vínculo'), 'b')
  await screen.findByRole('option', {name: /Gerente Sul/})
  expect(screen.getByRole('option', {name: /Desativado/})).toBeDisabled()
  expect(screen.getByText('Desativado: Conta desativada')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Conta existente'), '2')
  expect(screen.getByRole('button', {name: 'Revisar vínculo'})).toBeDisabled()
  await user.type(screen.getByLabelText('Comprovação administrativa'), 'Autorização conferida com titular em atendimento 123')
  await user.click(screen.getByRole('checkbox'))
  await user.click(screen.getByRole('button', {name: 'Revisar vínculo'}))
  expect(fetchMock.mock.calls.some(([, opts]) => opts?.method === 'POST')).toBe(false)
  await user.click(screen.getByRole('button', {name: 'Confirmar vínculo'}))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/platform/organizations/r/login-gestores/g/vinculos', expect.objectContaining({method: 'POST', body: JSON.stringify({tenantId: 'b', userId: '2', evidencia: 'Autorização conferida com titular em atendimento 123'})})))
})

it('mostra histórico e revogação, sem criar usuários ou alterar papéis', async () => {
  const user = userEvent.setup(); show()
  expect(await screen.findByText(/Revogado em 2026-10-15 por 8/)).toBeInTheDocument()
  await user.click(screen.getByText('Histórico dos acessos entre unidades'))
  expect(screen.getByText(/Encerrado em 2026-10-16: Logout/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', {name: 'Revogar vínculo'}))
  const buttons = screen.getAllByRole('button', {name: 'Revogar vínculo'})
  await user.click(buttons[buttons.length - 1])
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/platform/organizations/r/login-gestores/g/vinculos/v', expect.objectContaining({method: 'DELETE'})))
})
