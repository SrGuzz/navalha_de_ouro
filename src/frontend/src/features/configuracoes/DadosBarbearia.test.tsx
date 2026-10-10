import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Barbearia } from '@/types/domain'
import { ConfiguracoesPage } from './ConfiguracoesPage'

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })

let barbearia: Barbearia
let patches: Record<string, unknown>[] = []
let respostaPatch: (corpo: Record<string, unknown>) => Response

function renderPagina() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ConfiguracoesPage />
    </QueryClientProvider>,
  )
}

describe('Configurações › Dados da barbearia › Endereço', () => {
  beforeEach(() => {
    patches = []
    barbearia = { id: 'x', nome: 'AW CODE', endereco: 'Rua Antiga, 10 — Centro', enderecoDetalhado: null, horarios: [] } as unknown as Barbearia
    respostaPatch = (corpo) => json({ ...barbearia, ...corpo })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          const corpo = JSON.parse(String(init.body))
          patches.push(corpo)
          return respostaPatch(corpo)
        }
        if (input.includes('/api/cep/01001000')) {
          return json({ cep: '01001-000', logradouro: 'Praça da Sé', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP' })
        }
        if (input.includes('/api/barbearia')) return json(barbearia)
        return json([])
      }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('mostra o endereço antigo em texto livre até preencher o CEP e salva em partes', async () => {
    const user = userEvent.setup()
    renderPagina()

    expect(await screen.findByText('Rua Antiga, 10 — Centro')).toBeInTheDocument()
    await user.type(screen.getByLabelText('CEP'), '01001000')
    await waitFor(() => expect(screen.getByLabelText('Rua / avenida')).toHaveValue('Praça da Sé'))
    await user.type(screen.getByLabelText('Número'), '100')
    await user.type(screen.getByLabelText('Complemento (opcional)'), 'Sala 4')

    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0].enderecoDetalhado).toEqual({
      cep: '01001-000', logradouro: 'Praça da Sé', numero: '100', complemento: 'Sala 4', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP',
    })
    expect(patches[0]).not.toHaveProperty('endereco')
  })

  it('sem mexer no endereço, salvar os outros dados mantém o endereço antigo', async () => {
    const user = userEvent.setup()
    renderPagina()
    await screen.findByText('Rua Antiga, 10 — Centro')

    await user.clear(screen.getByLabelText('Nome da barbearia'))
    await user.type(screen.getByLabelText('Nome da barbearia'), 'AW CODE Barbearia')
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).not.toHaveProperty('enderecoDetalhado')
  })

  it('endereço incompleto: aponta o que falta e não envia', async () => {
    const user = userEvent.setup()
    renderPagina()
    await screen.findByLabelText('CEP')

    await user.type(screen.getByLabelText('Rua / avenida'), 'Rua Sem Número')
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    expect(screen.getByText('Informe o número (ou S/N).')).toBeInTheDocument()
    expect(screen.getByText('Informe a cidade.')).toBeInTheDocument()
    expect(screen.getByLabelText('Número')).toHaveAttribute('aria-invalid', 'true')
    expect(patches).toHaveLength(0)
  })

  it('erro do servidor aparece no campo e o rascunho fica para corrigir', async () => {
    respostaPatch = () => json({ message: 'Escolha o estado (UF).', errors: { 'enderecoDetalhado.uf': ['Escolha o estado (UF).'] } }, 422)
    const user = userEvent.setup()
    renderPagina()

    await user.type(await screen.findByLabelText('CEP'), '01001000')
    await waitFor(() => expect(screen.getByLabelText('Rua / avenida')).toHaveValue('Praça da Sé'))
    await user.type(screen.getByLabelText('Número'), '100')
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    expect(await screen.findByText('Escolha o estado (UF).', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByLabelText('Número')).toHaveValue('100')
  })
})
