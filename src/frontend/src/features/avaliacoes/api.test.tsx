import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { PropsWithChildren } from 'react'
import { seedAuthState } from '@/test/auth-fixture'
import { useAvaliacoesDoCliente, useCreateAvaliacao, type NovaAvaliacao } from './api'

const fetchMock = vi.fn()
let client: QueryClient
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  seedAuthState({ clienteToken: 'token-cliente', cliente: { id: 'c1', nome: 'Cliente' } as never })
  window.history.replaceState(null, '', '/conta')
  fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify([])))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { cleanup(); client.clear(); vi.unstubAllGlobals() })
function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
it('consulta a conta autenticada sem enviar clienteId na URL', async () => {
  const { result } = renderHook(() => useAvaliacoesDoCliente('c1'), { wrapper })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
  expect(url).toBe('/api/avaliacoes')
  expect(init.headers).toMatchObject({ Authorization: 'Bearer token-cliente' })
})
it('envia apenas atendimento, estrelas e comentario mesmo com propriedade extra', async () => {
  const { result } = renderHook(() => useCreateAvaliacao(), { wrapper })
  await act(async () => {
    await result.current.mutateAsync({ clienteId: 'c-outra', agendamentoId: 'ag1', estrelas: 4, comentario: 'Bom' } as NovaAvaliacao)
  })
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
  expect(url).toBe('/api/avaliacoes')
  expect(JSON.parse(String(init.body))).toEqual({ agendamentoId: 'ag1', estrelas: 4, comentario: 'Bom' })
  expect(init.headers).toMatchObject({ Authorization: 'Bearer token-cliente' })
})
