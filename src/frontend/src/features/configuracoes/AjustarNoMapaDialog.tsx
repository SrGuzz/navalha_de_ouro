import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { enderecoParaMapa, type Coordenadas, type EnderecoDetalhado } from '@/lib/endereco'
import {
  aoRecusarChave,
  carregarGoogleMaps,
  mapId,
  paraCoordenadas,
  type MapaGoogle,
  type MarcadorGoogle,
} from '@/lib/googleMaps'

/** Centro do Brasil, quando nem a cidade é encontrada. */
const BRASIL = { lat: -14.235, lng: -51.925 }

type Estado = { fase: 'carregando' } | { fase: 'pronto'; aviso: string } | { fase: 'erro'; mensagem: string }

/**
 * Mapa do Google (satélite com nomes de ruas) para o dono marcar a entrada da
 * barbearia: arrastar o marcador ou tocar no mapa. Começa no ponto já salvo
 * ou no endereço localizado pelo Google; "Usar este ponto" devolve as
 * coordenadas para o formulário, que salva junto com os outros dados.
 */
export function AjustarNoMapaDialog({
  aberto,
  onFechar,
  endereco,
  inicial,
  onConfirmar,
}: {
  aberto: boolean
  onFechar: () => void
  endereco: EnderecoDetalhado
  inicial: Coordenadas | null
  onConfirmar: (ponto: Coordenadas) => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Marcar a barbearia no mapa</DialogTitle>
          <DialogDescription>
            Arraste o marcador ou toque no mapa na entrada da barbearia. É este ponto que o cliente vê no site e usa no
            “Como chegar”.
          </DialogDescription>
        </DialogHeader>
        {aberto && <Seletor endereco={endereco} inicial={inicial} onCancelar={onFechar} onConfirmar={onConfirmar} />}
      </DialogContent>
    </Dialog>
  )
}

function Seletor({
  endereco,
  inicial,
  onCancelar,
  onConfirmar,
}: {
  endereco: EnderecoDetalhado
  inicial: Coordenadas | null
  onCancelar: () => void
  onConfirmar: (ponto: Coordenadas) => void
}) {
  const elMapa = useRef<HTMLDivElement>(null)
  const [estado, setEstado] = useState<Estado>({ fase: 'carregando' })
  const [ponto, setPonto] = useState<Coordenadas | null>(inicial)
  // O endereço só é lido ao abrir: o mapa não recomeça se o formulário mudar por trás.
  const enderecoInicial = useRef(endereco)

  useEffect(() => {
    let ativo = true
    let marcador: MarcadorGoogle | null = null
    const ouvintes: Array<{ remove(): void }> = []
    const pararRecusa = aoRecusarChave(() => {
      if (ativo) setEstado({ fase: 'erro', mensagem: 'O Google Maps recusou a chave deste site. Confira as restrições da chave no Google Cloud.' })
    })

    void (async () => {
      try {
        const google = await carregarGoogleMaps()
        if (!ativo || !elMapa.current) return
        const { centro, zoom, aviso } = inicial
          ? { centro: inicial, zoom: 19, aviso: 'Este é o ponto salvo. Arraste o marcador se precisar ajustar.' }
          : await localizar(new google.Geocoder(), enderecoInicial.current)
        if (!ativo || !elMapa.current) return

        const mapa: MapaGoogle = new google.Map(elMapa.current, {
          center: centro,
          zoom,
          mapId: mapId(),
          // Raster de propósito (vale mais que o tipo do Map ID): no vetorial o
          // satélite aparecia sem nome de rua e de cidade.
          renderingType: google.RenderingType?.RASTER ?? 'RASTER',
          // Satélite sempre com os nomes (hybrid) ou o mapa comum.
          mapTypeId: 'hybrid',
          mapTypeControl: true,
          mapTypeControlOptions: { mapTypeIds: ['roadmap', 'hybrid'] },
          streetViewControl: false,
          fullscreenControl: false,
          clickableIcons: false,
          gestureHandling: 'greedy',
        })
        marcador = new google.AdvancedMarkerElement({ map: mapa, position: centro, gmpDraggable: true, title: 'Entrada da barbearia' })
        const atual = marcador
        ouvintes.push(
          atual.addListener('dragend', () => {
            if (atual.position) setPonto(paraCoordenadas(atual.position))
          }),
          mapa.addListener('click', (e) => {
            if (!e.latLng) return
            const novo = paraCoordenadas(e.latLng)
            atual.position = novo
            setPonto(novo)
          }),
        )
        setPonto(centro)
        setEstado({ fase: 'pronto', aviso })
      } catch {
        if (ativo) setEstado({ fase: 'erro', mensagem: 'Não foi possível abrir o mapa agora. Verifique a internet e tente de novo.' })
      }
    })()

    return () => {
      ativo = false
      pararRecusa()
      ouvintes.forEach((o) => o.remove())
      if (marcador) marcador.map = null
    }
    // O mapa é montado uma vez por abertura do diálogo (cada abertura conta na cota).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div className="relative">
        <div
          ref={elMapa}
          role="application"
          aria-label="Mapa para marcar a localização da barbearia"
          className="h-[min(60vh,420px)] w-full overflow-hidden rounded-xl border border-border bg-surface-2"
        />
        {estado.fase === 'carregando' && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Abrindo o mapa…
          </div>
        )}
        {estado.fase === 'erro' && (
          <div role="alert" className="absolute inset-0 flex items-center justify-center p-6 text-center text-[13px] text-red-soft">
            {estado.mensagem}
          </div>
        )}
      </div>
      {estado.fase === 'pronto' && (
        <p role="status" className="text-[12.5px] text-muted-foreground">
          {estado.aviso}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancelar}>
          Cancelar
        </Button>
        <Button
          type="button"
          disabled={estado.fase !== 'pronto' || !ponto}
          onClick={() => ponto && onConfirmar(ponto)}
          className="bg-gold text-primary-foreground hover:bg-gold-hover"
        >
          Usar este ponto
        </Button>
      </DialogFooter>
    </>
  )
}

/**
 * Ponto de partida: o endereço localizado pelo Google; sem o número, a rua ou a
 * cidade — o dono termina de ajustar arrastando o marcador.
 */
async function localizar(
  geocoder: { geocode(pedido: Record<string, unknown>): Promise<{ results: Array<{ geometry: { location: Parameters<typeof paraCoordenadas>[0]; location_type: string } }> }> },
  endereco: EnderecoDetalhado,
): Promise<{ centro: Coordenadas; zoom: number; aviso: string }> {
  const buscar = async (texto: string) => {
    try {
      const { results } = await geocoder.geocode({ address: texto, region: 'br', componentRestrictions: { country: 'BR' } })
      return results[0] ?? null
    } catch {
      return null // sem resultado (ZERO_RESULTS) ou falha: tenta o próximo nível
    }
  }

  const exato = await buscar(enderecoParaMapa(endereco))
  if (exato) {
    const naPorta = exato.geometry.location_type === 'ROOFTOP'
    return {
      centro: paraCoordenadas(exato.geometry.location),
      zoom: naPorta ? 19 : 18,
      aviso: naPorta
        ? 'Encontramos o endereço. Confira se o marcador está na entrada da barbearia e arraste se precisar.'
        : 'O Google achou só a rua ou um ponto aproximado. Arraste o marcador até a entrada da barbearia.',
    }
  }
  const cidade = await buscar(`${endereco.cidade} - ${endereco.uf}, Brasil`)
  if (cidade) {
    return {
      centro: paraCoordenadas(cidade.geometry.location),
      zoom: 14,
      aviso: 'Não achamos o endereço exato. Encontre a barbearia no mapa e toque nela para marcar.',
    }
  }
  return { centro: BRASIL, zoom: 4, aviso: 'Não achamos o endereço. Aproxime o mapa até a barbearia e toque nela para marcar.' }
}
