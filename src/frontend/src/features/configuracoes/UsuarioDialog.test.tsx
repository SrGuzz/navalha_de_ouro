import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { UsuarioDialog } from './UsuarioDialog'
import type { Usuario } from '@/types/domain'

const usuarioExistente: Usuario = {
  id: '3',
  nome: 'Camila Duarte',
  email: 'camila@navalhadeouro.com.br',
  perfil: 'recepcao',
}

// Registra as escritas para verificar o payload sem subir o MSW.
let escritas: Array<{ method: string; url: string; body: unknown }> = []

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method === 'GET') {
        return new Response(JSON.stringify([]), { headers: { 'Content-Type': 'application/json' } })
      }
      escritas.push({ method, url: input, body: JSON.parse(String(init?.body ?? 'null')) })
      return new Response(JSON.stringify({ id: '9' }), { headers: { 'Content-Type': 'application/json' } })
    }),
  )
}

function renderDialog(usuario: Usuario | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <UsuarioDialog open onOpenChange={() => {}} usuario={usuario} />
    </QueryClientProvider>,
  )
}

describe('UsuarioDialog', () => {
  beforeEach(() => {
    escritas = []
    stubFetch()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('exige senha ao criar um usuário', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome completo'), 'Paula Siqueira')
    await user.type(screen.getByLabelText('E-mail de acesso'), 'paula@navalhadeouro.com.br')
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }))

    expect(await screen.findByText('Defina uma senha de acesso')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('recusa senha curta', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome completo'), 'Paula Siqueira')
    await user.type(screen.getByLabelText('E-mail de acesso'), 'paula@navalhadeouro.com.br')
    await user.type(screen.getByLabelText('Senha de acesso'), 'curta')
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }))

    expect(await screen.findByText(/ao menos 8 caracteres/)).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('preenche o formulário com o usuário em edição', () => {
    renderDialog(usuarioExistente)

    expect(screen.getByLabelText('Nome completo')).toHaveValue('Camila Duarte')
    expect(screen.getByLabelText('E-mail de acesso')).toHaveValue('camila@navalhadeouro.com.br')
    expect(screen.getByRole('button', { name: 'Salvar alterações' })).toBeInTheDocument()
  })

  it('ao editar, senha em branco manda null e mantém a atual', async () => {
    const user = userEvent.setup()
    renderDialog(usuarioExistente)

    await user.clear(screen.getByLabelText('Nome completo'))
    await user.type(screen.getByLabelText('Nome completo'), 'Camila Duarte Lima')
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('PATCH')
    // Sem prefixo fixo: VITE_API_URL muda a base entre mock e backend real.
    expect(escritas[0].url).toMatch(/\/api\/usuarios\/3$/)
    expect(escritas[0].body).toMatchObject({
      nome: 'Camila Duarte Lima',
      email: 'camila@navalhadeouro.com.br',
      perfil: 'recepcao',
      senha: null,
      barbeiroId: null,
    })
  })

  it('confere a confirmação e pede letras e números na senha', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome completo'), 'Paula Siqueira')
    await user.type(screen.getByLabelText('E-mail de acesso'), 'paula@navalhadeouro.com.br')
    await user.type(screen.getByLabelText('Senha de acesso'), 'somenteletras')
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }))
    expect(await screen.findByText('Use letras e números na senha')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Senha de acesso'))
    await user.type(screen.getByLabelText('Senha de acesso'), 'senha1234')
    await user.type(screen.getByLabelText('Confirmar senha'), 'senha12345')
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }))
    expect(await screen.findByText('As senhas não conferem')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)

    await user.clear(screen.getByLabelText('Confirmar senha'))
    await user.type(screen.getByLabelText('Confirmar senha'), 'senha1234')
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }))
    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).toMatchObject({ senha: 'senha1234' })
  })

  it('mostra o que o perfil escolhido acessa no painel', () => {
    renderDialog(usuarioExistente)
    expect(screen.getByText('O que este perfil acessa')).toBeInTheDocument()
    expect(screen.getByText('Comandas / Caixa')).toBeInTheDocument()
    expect(screen.queryByText('Relatórios')).not.toBeInTheDocument()
  })
})
