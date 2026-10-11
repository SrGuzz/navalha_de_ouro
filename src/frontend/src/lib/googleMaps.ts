import type { Coordenadas } from './endereco'

/**
 * Google Maps JavaScript API — só no painel, para o dono marcar o ponto exato da
 * barbearia. O site do cliente continua com o iframe gratuito (MapaLocalizacao).
 * Cada abertura do mapa conta um carregamento na cota do Google, por isso o
 * script só é baixado quando o dono abre "Marcar no mapa".
 */

/** Chave e Map ID vêm do build (VITE_*). Sem os dois, o painel fica só com a prévia do iframe. */
export function googleMapsConfigurado(): boolean {
  return !!chave() && !!mapId()
}

export function mapId(): string {
  return String(import.meta.env.VITE_GOOGLE_MAPS_MAP_ID ?? '').trim()
}

function chave(): string {
  return String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim()
}

type LatLng = Coordenadas | { lat(): number; lng(): number }

export interface Ouvinte {
  remove(): void
}

export interface MapaGoogle {
  setCenter(c: Coordenadas): void
  setZoom(zoom: number): void
  addListener(evento: string, fn: (e: { latLng?: LatLng | null }) => void): Ouvinte
}

export interface MarcadorGoogle {
  position?: LatLng | null
  map: MapaGoogle | null
  addListener(evento: string, fn: () => void): Ouvinte
}

export interface ResultadoGeocode {
  geometry: { location: LatLng; location_type: string }
}

export interface GoogleMapsApi {
  Map: new (el: HTMLElement, opcoes: Record<string, unknown>) => MapaGoogle
  AdvancedMarkerElement: new (opcoes: Record<string, unknown>) => MarcadorGoogle
  Geocoder: new () => { geocode(pedido: Record<string, unknown>): Promise<{ results: ResultadoGeocode[] }> }
  RenderingType?: { RASTER: string }
}

/** LatLng do Google (métodos) ou literal → { lat, lng }. */
export function paraCoordenadas(p: LatLng): Coordenadas {
  return typeof p.lat === 'function' ? { lat: p.lat(), lng: (p as { lng(): number }).lng() } : (p as Coordenadas)
}

const CALLBACK = '__navalhaGoogleMapsPronto'
let carregamento: Promise<GoogleMapsApi> | null = null
const recusas = new Set<() => void>()

/** Avisa quando o Google recusa a chave (restrição de site/API ou faturamento). */
export function aoRecusarChave(fn: () => void): () => void {
  recusas.add(fn)
  return () => {
    recusas.delete(fn)
  }
}

/** Baixa o script uma única vez; falhou, a próxima tentativa baixa de novo. */
export function carregarGoogleMaps(): Promise<GoogleMapsApi> {
  if (carregamento) return carregamento
  if (!googleMapsConfigurado()) return Promise.reject(new Error('Google Maps não configurado.'))

  const global = window as unknown as Record<string, unknown>
  carregamento = new Promise<void>((resolve, reject) => {
    global[CALLBACK] = () => resolve()
    global.gm_authFailure = () => recusas.forEach((fn) => fn())
    const params = new URLSearchParams({
      key: chave(),
      v: 'weekly',
      loading: 'async',
      libraries: 'marker',
      language: 'pt-BR',
      region: 'BR',
      callback: CALLBACK,
    })
    const script = document.createElement('script')
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`
    script.async = true
    script.onerror = () => {
      script.remove()
      reject(new Error('Não foi possível carregar o Google Maps.'))
    }
    document.head.appendChild(script)
  }).then(async () => {
    const maps = (global.google as { maps: { importLibrary(nome: string): Promise<Record<string, unknown>> } }).maps
    const [mapas, marcadores, geocodificacao] = await Promise.all([
      maps.importLibrary('maps'),
      maps.importLibrary('marker'),
      maps.importLibrary('geocoding'),
    ])
    return {
      Map: mapas.Map,
      AdvancedMarkerElement: marcadores.AdvancedMarkerElement,
      Geocoder: geocodificacao.Geocoder,
      RenderingType: mapas.RenderingType,
    } as GoogleMapsApi
  })
  carregamento.catch(() => {
    carregamento = null
  })
  return carregamento
}
