import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Global = Record<string, unknown>

async function modulo() {
  vi.resetModules()
  return import('./googleMaps')
}

describe('carregador do Google Maps (só o painel)', () => {
  beforeEach(() => {
    document.head.querySelectorAll('script[src*="maps.googleapis.com"]').forEach((s) => s.remove())
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    delete (window as unknown as Global).google
  })

  it('sem chave ou sem Map ID não está configurado e não baixa nada', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'chave-teste')
    vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', '')
    const { carregarGoogleMaps, googleMapsConfigurado } = await modulo()

    expect(googleMapsConfigurado()).toBe(false)
    await expect(carregarGoogleMaps()).rejects.toThrow('não configurado')
    expect(document.querySelector('script[src*="maps.googleapis.com"]')).toBeNull()
  })

  it('baixa o script uma vez, em português, e entrega as bibliotecas', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'chave-teste')
    vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', 'map-id')
    const { carregarGoogleMaps, aoRecusarChave } = await modulo()

    const primeira = carregarGoogleMaps()
    expect(carregarGoogleMaps()).toBe(primeira)
    const scripts = document.querySelectorAll<HTMLScriptElement>('script[src*="maps.googleapis.com"]')
    expect(scripts).toHaveLength(1)
    const url = new URL(scripts[0].src)
    expect(url.searchParams.get('key')).toBe('chave-teste')
    expect(url.searchParams.get('language')).toBe('pt-BR')
    expect(url.searchParams.get('libraries')).toBe('marker')

    const global = window as unknown as Global
    global.google = {
      maps: {
        importLibrary: async (nome: string) =>
          ({ maps: { Map: 'Map', RenderingType: { RASTER: 'RASTER' } }, marker: { AdvancedMarkerElement: 'Marker' }, geocoding: { Geocoder: 'Geocoder' } })[nome],
      },
    }
    ;(global[url.searchParams.get('callback')!] as () => void)()
    await expect(primeira).resolves.toEqual({ Map: 'Map', AdvancedMarkerElement: 'Marker', Geocoder: 'Geocoder', RenderingType: { RASTER: 'RASTER' } })

    // Chave recusada (restrição de site/API): o Google chama gm_authFailure.
    const recusada = vi.fn()
    aoRecusarChave(recusada)
    ;(global.gm_authFailure as () => void)()
    expect(recusada).toHaveBeenCalled()
  })

  it('falhou o download: a próxima tentativa baixa de novo', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'chave-teste')
    vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', 'map-id')
    const { carregarGoogleMaps } = await modulo()

    const primeira = carregarGoogleMaps()
    document.querySelector<HTMLScriptElement>('script[src*="maps.googleapis.com"]')!.onerror?.(new Event('error'))
    await expect(primeira).rejects.toThrow('Não foi possível carregar')

    expect(carregarGoogleMaps()).not.toBe(primeira)
    expect(document.querySelectorAll('script[src*="maps.googleapis.com"]')).toHaveLength(1)
  })
})
