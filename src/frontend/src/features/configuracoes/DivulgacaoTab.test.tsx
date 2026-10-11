import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DivulgacaoTab } from './DivulgacaoTab'

const h = vi.hoisted(() => ({
  barbearia: null as unknown,
  toDataURL: vi.fn(),
  writeText: vi.fn(),
}))

vi.mock('./api', () => ({ useBarbearia: () => ({ data: h.barbearia }) }))
vi.mock('qrcode', () => ({ default: { toDataURL: h.toDataURL } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

describe('DivulgacaoTab — link, QR Code e Instagram', () => {
  afterEach(() => {
    h.barbearia = null
    vi.clearAllMocks()
  })

  it('gera o QR Code do endereço da barbearia e oferece o download', async () => {
    h.barbearia = { nome: 'Navalha de Ouro', pronto: true }
    h.toDataURL.mockResolvedValue('data:image/png;base64,QR')
    render(<DivulgacaoTab />)

    const link = `${window.location.origin}/`
    expect(screen.getByText(link)).toBeInTheDocument()
    expect(h.toDataURL).toHaveBeenCalledWith(link, expect.objectContaining({ width: 1024 }))

    const img = await screen.findByAltText('QR Code do agendamento da Navalha de Ouro')
    expect(img).toHaveAttribute('src', 'data:image/png;base64,QR')
    const baixar = screen.getByRole('link', { name: /baixar qr code/i })
    expect(baixar).toHaveAttribute('download', 'qrcode-navalha-de-ouro.png')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('copia o link e monta o compartilhamento do WhatsApp', async () => {
    h.barbearia = { nome: 'Navalha de Ouro', pronto: true }
    h.toDataURL.mockResolvedValue('data:image/png;base64,QR')
    h.writeText.mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: h.writeText }, configurable: true })
    render(<DivulgacaoTab />)

    fireEvent.click(screen.getByRole('button', { name: /copiar link/i }))
    await waitFor(() => expect(h.writeText).toHaveBeenCalledWith(`${window.location.origin}/`))

    const whats = screen.getByRole('link', { name: /compartilhar no whatsapp/i })
    // api.whatsapp.com/send preserva os emojis (pelo wa.me chegavam como "�").
    expect(whats.getAttribute('href')).toContain('https://api.whatsapp.com/send?text=')
    expect(decodeURIComponent(whats.getAttribute('href')!.split('text=')[1])).toContain('💈')
    expect(decodeURIComponent(whats.getAttribute('href') ?? '')).toContain('Navalha de Ouro')
    expect(screen.getByText(/links da bio/i)).toBeInTheDocument()

    // Prévia da mensagem e "Copiar mensagem" (para a saudação do WhatsApp Business).
    expect(screen.getByLabelText('Prévia da mensagem')).toHaveTextContent('Navalha de Ouro agora tem agendamento online!')
    fireEvent.click(screen.getByRole('button', { name: /copiar mensagem/i }))
    await waitFor(() => expect(h.writeText).toHaveBeenLastCalledWith(expect.stringContaining('Agende em poucos toques')))
  })

  it('avisa quando o site ainda está em preparação', async () => {
    h.barbearia = { nome: 'Nova', pronto: false }
    h.toDataURL.mockResolvedValue('data:image/png;base64,QR')
    render(<DivulgacaoTab />)
    expect(screen.getByRole('status')).toHaveTextContent(/em preparação/i)
    await screen.findByAltText(/QR Code/)
  })
})
