import type {ReactNode} from 'react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderHook, waitFor} from '@testing-library/react'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {useDisponibilidade} from './api'

afterEach(() => vi.unstubAllGlobals())
describe('Disponibilidade ao reagendar', () => {
  it('envia a própria reserva e separa a consulta normal e a de reagendamento no cache', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost')
      calls.push(url.search)
      return new Response(JSON.stringify({slots: url.searchParams.has('agendamentoId') ? [{inicioMin: 750, hora: '12:30'}] : []}), {headers: {'Content-Type': 'application/json'}})
    }))
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    const wrapper = ({children}: {children: ReactNode}) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const {result, rerender, unmount} = renderHook(({id}: {id?: string}) => useDisponibilidade('b1', '2026-10-22', 45, id), {initialProps: {id: undefined as string | undefined}, wrapper})
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.slots).toEqual([])
    rerender({id: 'reserva/minha'})
    await waitFor(() => expect(result.current.data?.slots).toEqual([{inicioMin: 750, hora: '12:30'}]))
    expect(calls).toHaveLength(2)
    expect(new URLSearchParams(calls[1]).get('agendamentoId')).toBe('reserva/minha')
    unmount()
    qc.clear()
  })
})
