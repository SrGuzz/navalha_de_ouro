import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Barbearia } from '@/types/domain'
import { ConfiguracoesPage } from './ConfiguracoesPage'

// O mapa do Google é testado à parte (AjustarNoMapaDialog.test): aqui ele só
// devolve um ponto, como se o dono tivesse marcado.
vi.mock('./AjustarNoMapaDialog', () => ({
  AjustarNoMapaDialog: ({ aberto, onConfirmar }: { aberto: boolean; onConfirmar: (p: { lat: number; lng: number }) => void }) =>
    aberto ? (
      <button type="button" onClick={() => onConfirmar({ lat: -23.5507, lng: -46.6342 })}>
        confirmar ponto
      </button>
    ) : null,
}))

const SE = { cep: '01001-000', logradouro: 'Praça da Sé', numero: '100', complemento: null, bairro: 'Sé', cidade: 'São Paulo', uf: 'SP' }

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
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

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

  it('sem o Google Maps configurado, fica só a prévia (sem "Marcar no mapa")', async () => {
    barbearia = { ...barbearia, enderecoDetalhado: SE } as Barbearia
    renderPagina()

    await waitFor(() => expect(screen.getByLabelText('Número')).toHaveValue('100'))
    expect(screen.queryByRole('button', { name: 'Marcar no mapa' })).not.toBeInTheDocument()
  })

  it('marca o ponto no mapa, mostra na prévia e salva junto', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'chave-teste')
    vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', 'map-id')
    barbearia = { ...barbearia, enderecoDetalhado: SE } as Barbearia
    const user = userEvent.setup()
    renderPagina()

    await user.click(await screen.findByRole('button', { name: 'Marcar no mapa' }))
    await user.click(screen.getByRole('button', { name: 'confirmar ponto' }))

    expect(screen.getByText(/Ponto marcado no mapa/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ajustar no mapa' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTitle(/^Mapa — /).getAttribute('src')).toContain('q=-23.550700%2C-46.634200'))

    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0].localizacao).toEqual({ lat: -23.5507, lng: -46.6342 })
  })

  it('mudar o número descarta o ponto salvo e pede para marcar de novo; o complemento não', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'chave-teste')
    vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', 'map-id')
    barbearia = { ...barbearia, enderecoDetalhado: SE, localizacao: { lat: -23.55, lng: -46.63 } } as Barbearia
    const user = userEvent.setup()
    renderPagina()

    await user.type(await screen.findByLabelText('Complemento (opcional)'), 'Loja 2')
    expect(screen.getByText(/Ponto marcado no mapa/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Número'), '0')
    expect(screen.getByText('O endereço mudou: marque o ponto no mapa de novo.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0].localizacao).toBeNull()
    expect((patches[0].enderecoDetalhado as { numero: string }).numero).toBe('1000')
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
