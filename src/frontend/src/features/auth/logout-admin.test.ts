import { afterEach, expect, it, vi } from 'vitest'
import { logoutAdmin } from './api'
import { useAuthStore } from '@/store/auth-store'

const h = vi.hoisted(() => ({push: vi.fn()}))
vi.mock('@/pwa/push', () => ({encerrarPushDaSessao: h.push}))
afterEach(() => vi.unstubAllGlobals())

it('push pendente não bloqueia revogação da família e resposta antiga preserva login novo', async () => {
  h.push.mockReturnValue(new Promise<void>(() => {}))
  const user = {id: 1, nome: 'Gestor', email: 'g@test.com', perfil: 'dono' as const}
  await useAuthStore.getState().setAdmin('pat-capturado', user)
  let respond!: (response: Response) => void
  const fetch = vi.fn(() => new Promise<Response>((resolve) => {respond = resolve}))
  vi.stubGlobal('fetch', fetch)
  const work = logoutAdmin()
  expect(useAuthStore.getState().adminToken).toBeNull()
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({method: 'POST', headers: expect.objectContaining({Authorization: 'Bearer pat-capturado'})})))
  expect(h.push).toHaveBeenCalledWith('pat-capturado')
  await useAuthStore.getState().setAdmin('login-novo', {...user, id: 2})
  respond(new Response(null, {status: 204}))
  await work
  expect(useAuthStore.getState().adminToken).toBe('login-novo')
  expect(useAuthStore.getState().admin?.id).toBe(2)
})
