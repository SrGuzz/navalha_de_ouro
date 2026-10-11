import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Coordenadas, EnderecoDetalhado } from '@/lib/endereco'
import { AjustarNoMapaDialog } from './AjustarNoMapaDialog'

type Ouvintes = Record<string, (e?: unknown) => void>

// Google Maps simulado: guarda opções, marcador e ouvintes para o teste acionar.
const h = vi.hoisted(() => ({
  geocode: vi.fn(),
  carregar: vi.fn(),
  recusar: null as null | (() => void),
  mapas: [] as Array<{ opcoes: Record<string, unknown>; ouvintes: Ouvintes }>,
  marcadores: [] as Array<{ position: unknown; map: unknown; opcoes: Record<string, unknown>; ouvintes: Ouvintes }>,
}))

vi.mock('@/lib/googleMaps', async (original) => ({
  ...(await original<typeof import('@/lib/googleMaps')>()),
  mapId: () => 'map-id-teste',
  carregarGoogleMaps: () => h.carregar(),
  aoRecusarChave: (fn: () => void) => {
    h.recusar = fn
    return () => {
      h.recusar = null
    }
  },
}))

class MapaFalso {
  ouvintes: Ouvintes = {}
  opcoes: Record<string, unknown>
  constructor(_el: HTMLElement, opcoes: Record<string, unknown>) {
    this.opcoes = opcoes
    h.mapas.push(this)
  }
  addListener(evento: string, fn: (e?: unknown) => void) {
    this.ouvintes[evento] = fn
    return { remove: () => {} }
  }
  setCenter() {}
  setZoom() {}
}

class MarcadorFalso {
  ouvintes: Ouvintes = {}
  position: unknown
  map: unknown
  opcoes: Record<string, unknown>
  constructor(opcoes: Record<string, unknown>) {
    this.opcoes = opcoes
    this.position = opcoes.position
    this.map = opcoes.map
    h.marcadores.push(this)
  }
  addListener(evento: string, fn: () => void) {
    this.ouvintes[evento] = fn
    return { remove: () => {} }
  }
}

const API = {
  RenderingType: { RASTER: 'RASTER', VECTOR: 'VECTOR' },
  Map: MapaFalso,
  AdvancedMarkerElement: MarcadorFalso,
  Geocoder: class {
    geocode(pedido: unknown) {
      return h.geocode(pedido)
    }
  },
}

const SE: EnderecoDetalhado = {
  cep: '01001-000', logradouro: 'Praça da Sé', numero: '100', complemento: 'Sala 4', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP',
}

function renderDialogo(inicial: Coordenadas | null = null) {
  const onConfirmar = vi.fn()
  const onFechar = vi.fn()
  render(<AjustarNoMapaDialog aberto onFechar={onFechar} endereco={SE} inicial={inicial} onConfirmar={onConfirmar} />)
  return { onConfirmar, onFechar }
}

describe('AjustarNoMapaDialog — o dono marca a entrada da barbearia', () => {
  afterEach(() => {
    vi.clearAllMocks()
    h.mapas.length = 0
    h.marcadores.length = 0
  })

  it('começa no endereço achado pelo Google; arrastar o marcador muda o ponto confirmado', async () => {
    h.carregar.mockResolvedValue(API)
    h.geocode.mockResolvedValue({ results: [{ geometry: { location: { lat: () => -23.5503, lng: () => -46.6339 }, location_type: 'ROOFTOP' } }] })
    const user = userEvent.setup()
    const { onConfirmar } = renderDialogo()

    expect(await screen.findByText(/Encontramos o endereço/)).toBeInTheDocument()
    // Sem o complemento, que atrapalha o Google a achar o lugar.
    expect(h.geocode).toHaveBeenCalledWith(expect.objectContaining({ address: 'Praça da Sé, 100 - Sé, São Paulo - SP, 01001-000' }))
    expect(h.mapas[0].opcoes).toMatchObject({ center: { lat: -23.5503, lng: -46.6339 }, zoom: 19, mapId: 'map-id-teste', mapTypeId: 'hybrid' })
    // Satélite com nomes de rua e cidade: raster (o vetorial mostrava só a foto).
    expect(h.mapas[0].opcoes).toMatchObject({ renderingType: 'RASTER', mapTypeControlOptions: { mapTypeIds: ['roadmap', 'hybrid'] } })
    expect(h.marcadores[0].opcoes).toMatchObject({ gmpDraggable: true })

    h.marcadores[0].position = { lat: -23.5507, lng: -46.6342 }
    h.marcadores[0].ouvintes.dragend()
    await user.click(screen.getByRole('button', { name: 'Usar este ponto' }))

    expect(onConfirmar).toHaveBeenCalledWith({ lat: -23.5507, lng: -46.6342 })
  })

  it('endereço aproximado: avisa para arrastar e um toque no mapa move o marcador', async () => {
    h.carregar.mockResolvedValue(API)
    h.geocode.mockResolvedValue({ results: [{ geometry: { location: { lat: -23.55, lng: -46.63 }, location_type: 'GEOMETRIC_CENTER' } }] })
    const user = userEvent.setup()
    const { onConfirmar } = renderDialogo()

    expect(await screen.findByText(/achou só a rua/)).toBeInTheDocument()
    h.mapas[0].ouvintes.click({ latLng: { lat: () => -23.5511, lng: () => -46.6301 } })
    expect(h.marcadores[0].position).toEqual({ lat: -23.5511, lng: -46.6301 })

    await user.click(screen.getByRole('button', { name: 'Usar este ponto' }))
    expect(onConfirmar).toHaveBeenCalledWith({ lat: -23.5511, lng: -46.6301 })
  })

  it('com ponto salvo, abre nele sem consultar o endereço', async () => {
    h.carregar.mockResolvedValue(API)
    renderDialogo({ lat: -23.56, lng: -46.64 })

    expect(await screen.findByText(/Este é o ponto salvo/)).toBeInTheDocument()
    expect(h.geocode).not.toHaveBeenCalled()
    expect(h.mapas[0].opcoes).toMatchObject({ center: { lat: -23.56, lng: -46.64 }, zoom: 19 })
  })

  it('endereço não encontrado: cai na cidade', async () => {
    h.carregar.mockResolvedValue(API)
    h.geocode
      .mockRejectedValueOnce(new Error('ZERO_RESULTS'))
      .mockResolvedValueOnce({ results: [{ geometry: { location: { lat: -23.5, lng: -46.6 }, location_type: 'APPROXIMATE' } }] })
    renderDialogo()

    expect(await screen.findByText(/Encontre a barbearia no mapa/)).toBeInTheDocument()
    expect(h.geocode).toHaveBeenLastCalledWith(expect.objectContaining({ address: 'São Paulo - SP, Brasil' }))
    expect(h.mapas[0].opcoes).toMatchObject({ zoom: 14 })
  })

  it('falha ao carregar o Google: explica e não deixa confirmar', async () => {
    h.carregar.mockRejectedValue(new Error('rede'))
    const user = userEvent.setup()
    const { onConfirmar, onFechar } = renderDialogo()

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir o mapa agora')
    expect(screen.getByRole('button', { name: 'Usar este ponto' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onFechar).toHaveBeenCalled()
    expect(onConfirmar).not.toHaveBeenCalled()
  })

  it('chave recusada pelo Google: diz o que conferir', async () => {
    h.carregar.mockReturnValue(new Promise(() => {}))
    renderDialogo()

    expect(screen.getByText(/Abrindo o mapa/)).toBeInTheDocument()
    act(() => h.recusar?.())
    expect(await screen.findByRole('alert')).toHaveTextContent('recusou a chave deste site')
  })
})
