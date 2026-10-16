import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { PwaProvider } from './PwaProvider'
import { usePwa } from './context'

const h = vi.hoisted(() => ({ registrou: false, barbeariaHabilitada: [] as boolean[] }))

vi.mock('@/lib/contextoDoHost', () => ({ ehHostDeRede: () => true, MARCADOR_DO_HOST: 'navalha:host-context' }))
vi.mock('./register', () => ({
  pwaHabilitadaNoBuild: () => true,
  registrarServiceWorker: async () => {
    h.registrou = true
    return null
  },
}))
vi.mock('@/features/configuracoes/api', () => ({
  useBarbearia: (habilitado = true) => {
    h.barbeariaHabilitada.push(habilitado)
    return { data: habilitado ? { nome: 'Barbearia Teste' } : undefined }
  },
}))

function Sonda() {
  const pwa = usePwa()
  return <div data-testid="pwa">{`${pwa.contexto}|${pwa.modoInstalacao}|${pwa.nomeApp}`}</div>
}

afterEach(() => {
  document.head.innerHTML = ''
})

describe('PwaProvider no endereço de rede (defesa extra)', () => {
  it('não registra service worker, não oferece instalação nem busca a barbearia', async () => {
    render(
      <PwaProvider>
        <Sonda />
      </PwaProvider>,
    )
    await act(async () => {
      const evento = new Event('beforeinstallprompt', { cancelable: true })
      window.dispatchEvent(evento)
      expect(evento.defaultPrevented).toBe(false)
    })
    expect(screen.getByTestId('pwa')).toHaveTextContent('network|null|null')
    expect(h.registrou).toBe(false)
    expect(h.barbeariaHabilitada.every((v) => v === false)).toBe(true)
    expect(document.head.querySelector('link[rel="manifest"]')).toBeNull()
  })
})
