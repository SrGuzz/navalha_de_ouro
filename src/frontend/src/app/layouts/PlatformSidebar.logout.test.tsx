import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/lib/query-client'
import { AUTH_KEY, useAuthStore } from '@/store/auth-store'
import { seedAuthState } from '@/test/auth-fixture'
import { PlatformSidebar } from './PlatformSidebar'

const h = vi.hoisted(() => ({navigate: vi.fn()}))
vi.mock('react-router-dom', async (original) => ({...await original<typeof import('react-router-dom')>(), useNavigate: () => h.navigate}))
vi.mock('@/pwa/InstallAppButton', () => ({InstallAppButton: () => null}))
const platform = {id: 1, nome: 'AW Code', email: 'platform@example.test', tipo: 'platform_admin'}
beforeEach(() => {
  h.navigate.mockReset(); queryClient.clear()
  seedAuthState({platformToken: 'pat-original', platform, adminToken: 'admin-independente', admin: {id: 5, nome: 'Dono', email: 'd@example.test', perfil: 'dono'}, clienteToken: null, cliente: null})
  queryClient.setQueryData(['platform', 'private'], 'dados privados')
  window.history.replaceState(null, '', '/platform')
})
afterEach(() => {queryClient.clear(); vi.unstubAllGlobals()})
function show() {return render(<QueryClientProvider client={queryClient}><MemoryRouter><PlatformSidebar /></MemoryRouter></QueryClientProvider>)}

it('Sair revoga o PAT capturado no backend e limpa sessão/cache locais', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, {status: 204})); vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup(); show()
  await user.click(screen.getByRole('button', {name: 'Sair'}))
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/platform/auth/logout', expect.objectContaining({method: 'POST', credentials: 'omit', headers: expect.objectContaining({Authorization: 'Bearer pat-original'})})))
  expect(useAuthStore.getState().platformToken).toBeNull()
  expect(useAuthStore.getState().adminToken).toBe('admin-independente')
  expect(queryClient.getQueryData(['platform', 'private'])).toBeUndefined()
  expect(h.navigate).toHaveBeenCalledWith('/platform/login', {replace: true})
})

it.each(['network', '401'] as const)('falha %s preserva limpeza local sem retry automático', async (failure) => {
  const fetch = vi.fn()
  if (failure === 'network') fetch.mockRejectedValue(new TypeError('Failed to fetch'))
  else fetch.mockResolvedValue(new Response(null, {status: 401}))
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup(); show(); await user.click(screen.getByRole('button', {name: 'Sair'}))
  await waitFor(() => expect(h.navigate).toHaveBeenCalled())
  expect(useAuthStore.getState().platformToken).toBeNull()
  expect(queryClient.getQueryData(['platform', 'private'])).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(1)
  window.dispatchEvent(new Event('online'))
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each(['204', '401', 'network'] as const)('resposta antiga %s não limpa nem navega um login novo; cliques repetidos não duplicam POST', async (status) => {
  let finish!: (response: Response) => void, fail!: (error: Error) => void
  const fetch = vi.fn(() => new Promise<Response>((resolve, reject) => {finish = resolve; fail = reject})); vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup(); show()
  const button = screen.getByRole('button', {name: 'Sair'})
  await user.click(button); await user.click(button)
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  await act(async () => {await useAuthStore.getState().setPlatform('login-novo', {...platform, id: 2})})
  queryClient.setQueryData(['platform', 'private'], 'dados novos')
  h.navigate.mockClear()
  await act(async () => {if (status === 'network') fail(new TypeError('Failed to fetch')); else finish(new Response(null, {status: Number(status)}))})
  expect(useAuthStore.getState().platformToken).toBe('login-novo')
  expect(queryClient.getQueryData(['platform', 'private'])).toBe('dados novos')
  expect(h.navigate).not.toHaveBeenCalled()
})

it('logout recebido por storage event fecha a sessão e o cache em outra aba', () => {
  show()
  const current = useAuthStore.getState()
  localStorage.setItem(AUTH_KEY, JSON.stringify({state: {...current, platformToken: null, platform: null, revisions: {...current.revisions, platform: current.revisions.platform + 1}}, version: 0}))
  act(() => window.dispatchEvent(new StorageEvent('storage', {key: AUTH_KEY})))
  expect(useAuthStore.getState().platformToken).toBeNull()
  expect(queryClient.getQueryData(['platform', 'private'])).toBeUndefined()
  expect(useAuthStore.getState().adminToken).toBe('admin-independente')
})

it('novo PAT pode sair enquanto o POST anterior está pendente, sem efeitos tardios nas sessões posteriores', async () => {
  const responses: ((response: Response) => void)[] = []
  const fetch = vi.fn(() => new Promise<Response>((resolve) => {responses.push(resolve)})); vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup(); show()
  const button = screen.getByRole('button', {name: 'Sair'})
  await user.click(button)
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  await act(async () => {await useAuthStore.getState().setPlatform('segundo-pat', {...platform, id: 2})})
  await user.click(button)
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  expect(fetch).toHaveBeenNthCalledWith(1, '/api/platform/auth/logout', expect.objectContaining({headers: expect.objectContaining({Authorization: 'Bearer pat-original'})}))
  expect(fetch).toHaveBeenNthCalledWith(2, '/api/platform/auth/logout', expect.objectContaining({headers: expect.objectContaining({Authorization: 'Bearer segundo-pat'})}))
  await act(async () => {await useAuthStore.getState().setPlatform('terceiro-pat', {...platform, id: 3})})
  queryClient.setQueryData(['platform', 'private'], 'dados da sessão mais recente')
  h.navigate.mockClear()
  await act(async () => responses[0](new Response(null, {status: 204})))
  await act(async () => responses[1](new Response(null, {status: 401})))
  expect(useAuthStore.getState().platformToken).toBe('terceiro-pat')
  expect(useAuthStore.getState().adminToken).toBe('admin-independente')
  expect(queryClient.getQueryData(['platform', 'private'])).toBe('dados da sessão mais recente')
  expect(h.navigate).not.toHaveBeenCalled()
})
