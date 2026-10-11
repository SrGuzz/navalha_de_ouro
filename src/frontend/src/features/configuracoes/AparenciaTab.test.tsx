import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { AparenciaConfig, TemaDoSite } from './api'
import { AparenciaTab } from './AparenciaTab'

const PADRAO: TemaDoSite = { id: 'padrao', nome: 'Tema padrão', tema: 'escuro', corDestaque: null, padrao: true }
const PADRAO_CLARO: TemaDoSite = { id: 'padrao-claro', nome: 'Tema padrão claro', tema: 'claro', corDestaque: null, padrao: true }
const AZUL: TemaDoSite = { id: 't1', nome: 'Azul', tema: 'claro', corDestaque: '#2f6fe0', padrao: false }

function galeria(over: Partial<AparenciaConfig> = {}): AparenciaConfig {
  return { tema: 'escuro', corDestaque: null, permitido: true, ativoId: 'padrao', limite: 4, temas: [PADRAO, PADRAO_CLARO], ...over }
}

const h = vi.hoisted(() => ({
  aparencia: null as unknown as AparenciaConfig,
  criar: vi.fn(),
  salvar: vi.fn(),
  aplicar: vi.fn(),
  excluir: vi.fn(),
}))

vi.mock('./api', () => ({
  useAparencia: () => ({ data: h.aparencia, isLoading: false, isError: false }),
  useBarbearia: () => ({ data: { nome: 'AW CODE' } }),
  useCriarTema: () => ({ mutate: h.criar, isPending: false }),
  useSalvarTema: () => ({ mutate: h.salvar, isPending: false }),
  useAplicarTema: () => ({ mutate: h.aplicar, isPending: false }),
  useExcluirTema: () => ({ mutate: h.excluir, isPending: false }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function abrir(dados = galeria()) {
  h.aparencia = dados
  return render(
    <MemoryRouter>
      <AparenciaTab />
    </MemoryRouter>,
  )
}

const cartao = (nome: RegExp) => within(screen.getByRole('radiogroup', { name: 'Temas salvos' })).getByRole('radio', { name: nome })
const botao = (nome: string) => screen.getByRole('button', { name: nome })
/** O Tema padrão (escuro), sem pegar o "Tema padrão claro". */
const PADRAO_ESCURO = /^Tema padrão(?! claro)/
const modo = (nome: RegExp) => within(screen.getByRole('radiogroup', { name: 'Tema do site' })).getByRole('radio', { name: nome })

describe('AparenciaTab — galeria de temas do site (Pro)', () => {
  afterEach(() => vi.clearAllMocks())

  it('começa com o Tema padrão no site: não edita, e aplicar só quando o site está diferente', () => {
    abrir()

    expect(cartao(/Tema padrão.*No site/)).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText(/visual original do sistema/)).toBeInTheDocument()
    expect(modo(/Claro/)).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Salvar tema' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Excluir tema' })).not.toBeInTheDocument()
    expect(botao('Aplicar no site')).toBeDisabled()
  })

  it('cria um tema: nome sugerido, escolhe modo e cor, salva sem aplicar', () => {
    abrir()
    fireEvent.click(botao('Criar tema'))

    // Os temas padrão não contam na numeração.
    expect(screen.getByLabelText('Nome do tema')).toHaveValue('Tema 1')
    expect(botao('Aplicar no site')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Nome do tema'), { target: { value: 'Verão' } })
    fireEvent.click(modo(/Claro/))
    fireEvent.click(screen.getByRole('radio', { name: 'Azul' }))
    expect(screen.getByText('Tema claro')).toBeInTheDocument()

    fireEvent.click(botao('Salvar tema'))
    expect(h.criar).toHaveBeenCalledWith({ nome: 'Verão', tema: 'claro', corDestaque: '#2f6fe0' }, expect.anything())
    expect(h.aplicar).not.toHaveBeenCalled()
  })

  it('tema salvo fora do site: salvar só com mudança; aplicar só sem mudança pendente', () => {
    abrir(galeria({ temas: [PADRAO, PADRAO_CLARO, AZUL] }))
    fireEvent.click(cartao(/Azul/))

    expect(botao('Salvar tema')).toBeDisabled()
    expect(botao('Aplicar no site')).toBeEnabled()
    expect(screen.getByText('Este tema está salvo, mas não está no site.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Verde' }))
    expect(botao('Salvar tema')).toBeEnabled()
    expect(botao('Aplicar no site')).toBeDisabled()
    expect(screen.getByText(/Salve o tema antes de aplicar/)).toBeInTheDocument()

    // Desfazer a mudança volta ao estado salvo.
    fireEvent.click(screen.getByRole('radio', { name: 'Azul' }))
    expect(botao('Salvar tema')).toBeDisabled()
    fireEvent.click(botao('Aplicar no site'))
    expect(h.aplicar).toHaveBeenCalledWith('t1', expect.anything())
  })

  it('tema no site editado e salvo: avisa que o site ainda mostra a versão anterior e deixa aplicar', () => {
    abrir(galeria({ ativoId: 't1', tema: 'claro', corDestaque: '#1e6fd9', temas: [PADRAO, PADRAO_CLARO, AZUL] }))

    expect(cartao(/Azul.*No site/)).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText(/ainda mostra a versão anterior/)).toBeInTheDocument()
    expect(botao('Aplicar no site')).toBeEnabled()
  })

  it('renomear e salvar o tema do site não aplica', () => {
    abrir(galeria({ ativoId: 't1', tema: 'claro', corDestaque: '#2f6fe0', temas: [PADRAO, PADRAO_CLARO, AZUL] }))
    expect(botao('Aplicar no site')).toBeDisabled() // já está no site igual

    fireEvent.change(screen.getByLabelText('Nome do tema'), { target: { value: 'Azul mar' } })
    fireEvent.click(botao('Salvar tema'))
    expect(h.salvar).toHaveBeenCalledWith({ id: 't1', nome: 'Azul mar', tema: 'claro', corDestaque: '#2f6fe0' }, expect.anything())
    expect(h.aplicar).not.toHaveBeenCalled()
  })

  it('excluir pede confirmação; o do site avisa que o site volta ao Tema padrão', () => {
    abrir(galeria({ ativoId: 't1', tema: 'claro', corDestaque: '#2f6fe0', temas: [PADRAO, PADRAO_CLARO, AZUL] }))
    fireEvent.click(botao('Excluir tema'))

    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('o site volta para o Tema padrão')
    expect(h.excluir).not.toHaveBeenCalled()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Excluir tema' }))
    expect(h.excluir).toHaveBeenCalledWith('t1', expect.anything())
  })

  it('trocar de tema com alterações pede para descartar', () => {
    abrir(galeria({ temas: [PADRAO, PADRAO_CLARO, AZUL] }))
    fireEvent.click(cartao(/Azul/))
    fireEvent.click(screen.getByRole('radio', { name: 'Verde' }))

    fireEvent.click(cartao(PADRAO_ESCURO))
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveTextContent('Descartar as alterações?')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Descartar' }))
    expect(cartao(PADRAO_ESCURO)).toHaveAttribute('aria-checked', 'true')
  })

  it('com 2 temas personalizados não oferece criar outro', () => {
    abrir(galeria({ temas: [PADRAO, PADRAO_CLARO, AZUL, { ...AZUL, id: 't2', nome: 'Roxo' }] }))
    expect(screen.queryByRole('button', { name: 'Criar tema' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Novo tema' })).not.toBeInTheDocument()
    expect(screen.getByText('2 de 2 personalizados')).toBeInTheDocument()
  })

  it('Tema padrão claro: o mesmo visual com fundo claro, fixo e aplicável em qualquer plano', () => {
    abrir(galeria({ permitido: false }))
    fireEvent.click(cartao(/^Tema padrão claro/))

    expect(screen.getByRole('heading', { name: 'Tema padrão claro' })).toBeInTheDocument()
    expect(screen.getByText(/o que era escuro fica claro/)).toBeInTheDocument()
    expect(screen.getByText('Tema claro')).toBeInTheDocument() // prévia no fundo claro
    expect(modo(/Claro/)).toHaveAttribute('aria-checked', 'true')
    expect(modo(/Escuro/)).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Salvar tema' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Excluir tema' })).not.toBeInTheDocument()

    fireEvent.click(botao('Aplicar no site'))
    expect(h.aplicar).toHaveBeenCalledWith('padrao-claro', expect.anything())
  })

  it('com o Tema padrão claro no site, ele aparece marcado e aplicar fica desligado', () => {
    abrir(galeria({ ativoId: 'padrao-claro', tema: 'claro' }))

    expect(cartao(/^Tema padrão claro.*No site/)).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Este tema está no site.')).toBeInTheDocument()
    expect(botao('Aplicar no site')).toBeDisabled()
  })

  it('automático mostra a prévia nos dois temas e cor muito clara avisa o ajuste de tom', () => {
    abrir()
    fireEvent.click(botao('Criar tema'))
    fireEvent.click(modo(/Automático/))
    expect(screen.getByText('Tema escuro')).toBeInTheDocument()
    expect(screen.getByText('Tema claro')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Código da cor'), { target: { value: '#ffff00' } })
    expect(screen.getByText(/Ajustamos o tom da cor/)).toBeInTheDocument()
  })

  it('sem o recurso no plano: explica, trava os temas personalizados e ainda restaura o padrão', () => {
    abrir(galeria({ permitido: false, ativoId: 't1', tema: 'claro', corDestaque: '#2f6fe0', temas: [PADRAO, PADRAO_CLARO, AZUL] }))

    expect(screen.getByRole('status')).toHaveTextContent('Disponível no plano Pro')
    expect(screen.getByRole('link', { name: 'Ver planos' })).toHaveAttribute('href', '/admin/faturas')
    expect(screen.queryByRole('button', { name: 'Criar tema' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salvar tema' })).not.toBeInTheDocument()
    expect(modo(/Claro/)).toBeDisabled()

    fireEvent.click(cartao(PADRAO_ESCURO))
    fireEvent.click(botao('Aplicar no site'))
    expect(h.aplicar).toHaveBeenCalledWith('padrao', expect.anything())
  })
})
