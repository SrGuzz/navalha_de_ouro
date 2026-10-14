import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConteudoDoAvatar, FotoEditavel } from './FotoAvatar'

const h = vi.hoisted(() => ({ reduzir: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/foto', async (orig) => ({ ...(await orig<typeof import('@/lib/foto')>()), reduzirFoto: h.reduzir }))
vi.mock('sonner', () => ({ toast: h.toast }))

afterEach(() => vi.clearAllMocks())

describe('foto do avatar', () => {
  it('mostra a foto e, se ela não carregar, as iniciais', () => {
    const { container } = render(<ConteudoDoAvatar fotoUrl="https://lh3.googleusercontent.com/a/x">TP</ConteudoDoAvatar>)
    const img = container.querySelector('img')!
    expect(img).toHaveAttribute('src', 'https://lh3.googleusercontent.com/a/x')
    fireEvent.error(img)
    expect(screen.getByText('TP')).toBeInTheDocument()
  })

  it('sem foto, as iniciais', () => {
    render(<ConteudoDoAvatar fotoUrl={null}>TP</ConteudoDoAvatar>)
    expect(screen.getByText('TP')).toBeInTheDocument()
  })

  it('troca a foto (reduzida no navegador) e remove a enviada', async () => {
    h.reduzir.mockResolvedValue('data:image/jpeg;base64,AAAA')
    const enviar = vi.fn().mockResolvedValue({})
    const remover = vi.fn().mockResolvedValue(undefined)
    const { container } = render(
      <FotoEditavel nome="Thiago" fotoUrl={null} fotoPropria iniciais="TP" className="size-14" onEnviar={enviar} onRemover={remover} />,
    )

    const arquivo = new File(['x'], 'foto.jpg', { type: 'image/jpeg' })
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [arquivo] } })
    await waitFor(() => expect(enviar).toHaveBeenCalledWith('data:image/jpeg;base64,AAAA'))
    expect(h.reduzir).toHaveBeenCalledWith(arquivo)
    expect(h.toast.success).toHaveBeenCalledWith('Foto atualizada.')
    expect(screen.getByRole('button', { name: 'Trocar a foto de Thiago' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Remover foto' }))
    await waitFor(() => expect(remover).toHaveBeenCalled())
  })

  it('arquivo que não é imagem: avisa e não envia', async () => {
    const { FotoInvalida } = await import('@/lib/foto')
    h.reduzir.mockRejectedValue(new FotoInvalida('Escolha um arquivo de imagem (JPG, PNG ou WebP).'))
    const enviar = vi.fn()
    const { container } = render(<FotoEditavel nome="Thiago" iniciais="TP" className="size-14" onEnviar={enviar} onRemover={vi.fn()} />)

    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] } })
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith('Escolha um arquivo de imagem (JPG, PNG ou WebP).'))
    expect(enviar).not.toHaveBeenCalled()
    // Sem foto enviada, não há "Remover foto".
    expect(screen.queryByRole('button', { name: 'Remover foto' })).toBeNull()
  })
})
