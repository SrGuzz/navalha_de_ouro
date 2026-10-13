import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { EstadoPush } from './push'
import { NotificacoesButton } from './NotificacoesButton'

const h = vi.hoisted(() => ({
  estado: 'inativo' as EstadoPush,
  ativar: vi.fn(),
  desativar: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))
vi.mock('./push', () => ({
  estadoDoPush: async () => h.estado,
  ativarPush: h.ativar,
  desativarPush: h.desativar,
}))
vi.mock('sonner', () => ({ toast: h.toast }))

afterEach(() => vi.clearAllMocks())

describe('NotificacoesButton', () => {
  it('não aparece quando o aparelho ou o servidor não oferecem', async () => {
    h.estado = 'indisponivel'
    const { container } = render(<NotificacoesButton publico="equipe" />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('ativa e desativa neste aparelho', async () => {
    h.estado = 'inativo'
    h.ativar.mockResolvedValue('ativo')
    h.desativar.mockResolvedValue('inativo')
    const user = userEvent.setup()
    render(<NotificacoesButton publico="equipe" />)

    const botao = await screen.findByRole('button', { name: /Ativar notificações/ })
    expect(botao).toHaveAttribute('aria-pressed', 'false')
    expect(botao).toHaveTextContent('Aviso de horário novo, cancelado ou remarcado na sua agenda.')
    await user.click(botao)
    expect(h.ativar).toHaveBeenCalled()
    expect(h.toast.success).toHaveBeenCalledWith('Notificações ativadas neste aparelho.')

    const ativo = screen.getByRole('button', { name: /Notificações ativadas/ })
    expect(ativo).toHaveAttribute('aria-pressed', 'true')
    await user.click(ativo)
    expect(h.desativar).toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: /Ativar notificações/ })).toBeInTheDocument()
  })

  it('no iPhone fora do app instalado, mostra como instalar', async () => {
    h.estado = 'instalar-ios'
    const user = userEvent.setup()
    render(<NotificacoesButton publico="cliente" />)

    await user.click(await screen.findByRole('button', { name: /Ativar notificações/ }))
    expect(h.ativar).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Instalar no iPhone ou iPad' })).toBeInTheDocument()
  })

  it('bloqueadas: explica onde liberar', async () => {
    h.estado = 'bloqueado'
    const user = userEvent.setup()
    render(<NotificacoesButton publico="cliente" />)

    await user.click(await screen.findByRole('button', { name: /Notificações bloqueadas/ }))
    expect(h.toast.info).toHaveBeenCalledWith(expect.stringContaining('Libere nas configurações'))
  })
})
