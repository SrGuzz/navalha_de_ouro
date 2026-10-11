import { useEffect, useState } from 'react'
import { CheckCircle2, ExternalLink, MapPin, MapPinned, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapaLocalizacao, mapsDirectionsUrl } from '@/components/shared/MapaLocalizacao'
import { enderecoParaMapa, type Coordenadas, type EnderecoDetalhado } from '@/lib/endereco'
import { googleMapsConfigurado } from '@/lib/googleMaps'
import { cn } from '@/lib/utils'
import { AjustarNoMapaDialog } from './AjustarNoMapaDialog'

type Situacao = { tom: 'ok' | 'alerta' | 'neutro'; titulo: string; texto: string }

/**
 * Prévia do mapa da barbearia (o mesmo iframe do site) com a situação da
 * localização e as ações: marcar/ajustar o ponto exato no mapa do Google
 * (quando configurado), voltar a usar só o endereço e abrir no Google Maps.
 */
export function LocalizacaoNoMapa({
  endereco,
  ponto = null,
  onPontoChange,
  pontoDescartado = false,
  desabilitado = false,
}: {
  endereco: EnderecoDetalhado
  /** Ponto exato marcado no mapa (null = o mapa localiza pelo endereço). */
  ponto?: Coordenadas | null
  onPontoChange?: (ponto: Coordenadas | null) => void
  /** O endereço mudou e o ponto salvo deixou de valer. */
  pontoDescartado?: boolean
  desabilitado?: boolean
}) {
  const [marcando, setMarcando] = useState(false)
  // Prévia só com o endereço já reconhecível, e sem recarregar a cada tecla.
  const paraMapa = endereco.logradouro.trim() && endereco.cidade.trim() && endereco.uf ? enderecoParaMapa(endereco) : ''
  const [mapa, setMapa] = useState(paraMapa)
  useEffect(() => {
    const t = window.setTimeout(() => setMapa(paraMapa), 700)
    return () => window.clearTimeout(t)
  }, [paraMapa])
  const podeMarcar = !!onPontoChange && !!paraMapa && googleMapsConfigurado()

  const situacao: Situacao = ponto
    ? { tom: 'ok', titulo: 'Ponto marcado no mapa', texto: 'O cliente vê exatamente este local, com o botão “Como chegar”.' }
    : pontoDescartado && podeMarcar
      ? { tom: 'alerta', titulo: 'Localização desatualizada', texto: 'O endereço mudou: marque o ponto no mapa de novo.' }
      : mapa
        ? {
            tom: 'neutro',
            titulo: 'Localizado pelo endereço',
            texto: podeMarcar
              ? 'O mapa localiza pelo endereço e pode errar o ponto. Use “Marcar no mapa” para indicar a entrada exata.'
              : 'O mapa encontra a barbearia pelo endereço digitado. Confira se o ponto está certo.',
          }
        : { tom: 'neutro', titulo: 'Sem endereço', texto: 'Preencha o endereço para ver a prévia no mapa.' }
  const Icone = situacao.tom === 'ok' ? CheckCircle2 : situacao.tom === 'alerta' ? TriangleAlert : MapPin

  return (
    <div className="space-y-3">
      <div
        role="status"
        className={cn(
          'flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[12.5px]',
          situacao.tom === 'ok' && 'border-green/35 bg-green/8',
          situacao.tom === 'alerta' && 'border-gold/45 bg-gold/8',
          situacao.tom === 'neutro' && 'border-border bg-surface-1/60',
        )}
      >
        <Icone
          className={cn(
            'mt-0.5 size-4 flex-none',
            situacao.tom === 'ok' ? 'text-green' : situacao.tom === 'alerta' ? 'text-gold' : 'text-muted-foreground',
          )}
          aria-hidden
        />
        <div className="min-w-0">
          <div className={cn('font-semibold', situacao.tom === 'ok' ? 'text-green' : situacao.tom === 'alerta' ? 'text-ink-gold' : 'text-foreground')}>
            {situacao.titulo}
          </div>
          <p className="mt-0.5 leading-snug text-muted-foreground">{situacao.texto}</p>
        </div>
      </div>

      {mapa ? (
        <MapaLocalizacao endereco={mapa} ponto={ponto} alturaClassName="h-64 sm:h-80" />
      ) : (
        <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-6 text-center text-[12.5px] text-muted-foreground sm:h-80">
          <MapPinned className="size-6" aria-hidden />
          Preencha CEP, rua, cidade e UF para ver a prévia no mapa.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {podeMarcar && (
          <Button type="button" size="sm" variant="outline" onClick={() => setMarcando(true)} disabled={desabilitado}>
            <MapPin className="size-3.5" aria-hidden /> {ponto ? 'Ajustar no mapa' : 'Marcar no mapa'}
          </Button>
        )}
        {mapa && (
          <Button asChild size="sm" variant="ghost">
            <a href={mapsDirectionsUrl(mapa, ponto)} target="_blank" rel="noopener noreferrer">
              Abrir no Google Maps <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </Button>
        )}
        {podeMarcar && ponto && (
          <button
            type="button"
            onClick={() => onPontoChange?.(null)}
            disabled={desabilitado}
            className="ml-auto text-[11.5px] font-semibold text-muted-foreground hover:text-foreground"
          >
            Usar só o endereço
          </button>
        )}
      </div>

      {podeMarcar && (
        <AjustarNoMapaDialog
          aberto={marcando}
          onFechar={() => setMarcando(false)}
          endereco={endereco}
          inicial={ponto}
          onConfirmar={(novo) => {
            onPontoChange?.(novo)
            setMarcando(false)
          }}
        />
      )}
    </div>
  )
}
