import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConfiguracoesPage } from './ConfiguracoesPage'
import type { Barbearia } from '@/types/domain'

const barbearia: Barbearia = {
  id: 'x',
  nome: 'Navalha de Ouro',
  horarios: [
    { aberto: false, inicioMin: 480, fimMin: 1200 }, // domingo
    { aberto: false, inicioMin: 480, fimMin: 1200 }, // segunda
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // terça
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // quarta
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // quinta
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // sexta
    { aberto: true, inicioMin: 480, fimMin: 1080 }, // sábado
  ],
}

let escritas: Array<{ method: string; body: Record<string, unknown> }> = []

function renderHorarios() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ConfiguracoesPage />
    </QueryClientProvider>,
  )
}

describe('Configurações > Horários', () => {
  beforeEach(() => {
    escritas = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        if (method !== 'GET') {
          escritas.push({ method, body: JSON.parse(String(init?.body ?? '{}')) })
          return new Response(JSON.stringify(barbearia), { headers: { 'Content-Type': 'application/json' } })
        }
        const corpo = input.includes('/api/barbearia') ? barbearia : []
        return new Response(JSON.stringify(corpo), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  async function abrirAba() {
    const user = userEvent.setup()
    renderHorarios()
    await user.click(screen.getByRole('button', { name: 'Horários' }))
    return user
  }

  // O switch sozinho não comunicava nada — parecia "habilitar edição".
  it('escreve o estado de cada dia ao lado do switch', async () => {
    await abrirAba()

    await waitFor(() => expect(screen.getAllByText('Aberto')).toHaveLength(5))
    expect(screen.getAllByText('Fechado')).toHaveLength(2)
  })

  it('dá nome acessível ao switch e cabeçalho à coluna', async () => {
    await abrirAba()

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Abrir Terça' })).toBeInTheDocument())
    expect(screen.getByRole('switch', { name: 'Abrir Domingo' })).not.toBeChecked()
    expect(screen.getByText('Abre neste dia?')).toBeInTheDocument()
  })

  it('explica o dia fechado em vez de deixar a linha vazia', async () => {
    await abrirAba()

    await waitFor(() => expect(screen.getAllByText('Não atende neste dia')).toHaveLength(2))
  })

  it('abrir um dia revela os horários e salva o expediente', async () => {
    const user = await abrirAba()

    const domingo = await screen.findByRole('switch', { name: 'Abrir Domingo' })
    await user.click(domingo)

    expect(screen.getByLabelText('Abertura Domingo')).toBeInTheDocument()
    expect(screen.getByLabelText('Fechamento Domingo')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Salvar horários' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    const horarios = escritas[0].body.horarios as Array<{ aberto: boolean }>
    expect(horarios[0].aberto).toBe(true)
    expect(horarios[1].aberto).toBe(false)
  })
})
