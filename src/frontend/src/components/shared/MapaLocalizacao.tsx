import { coordenadasTexto, type Coordenadas } from '@/lib/endereco'
import { cn } from '@/lib/utils'

/**
 * URL do mapa incorporável (iframe). `output=embed` dispensa chave de API. Com o
 * ponto marcado pelo dono, o mapa usa as coordenadas — o Google não reinterpreta
 * o endereço em texto.
 */
export function mapsEmbedSrc(endereco: string, ponto?: Coordenadas | null): string {
  if (ponto) return `https://www.google.com/maps?q=${encodeURIComponent(coordenadasTexto(ponto))}&z=17&output=embed`
  return `https://www.google.com/maps?q=${encodeURIComponent(endereco)}&output=embed`
}

/** URL que abre a rota "como chegar" no app/site do Google Maps (até o ponto marcado, quando há). */
export function mapsDirectionsUrl(endereco: string, ponto?: Coordenadas | null): string {
  const destino = ponto ? coordenadasTexto(ponto) : endereco
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destino)}`
}

/**
 * Mapa incorporado da barbearia — o endereço cadastrado em Configurações › Dados
 * da barbearia, ou o ponto exato marcado no mapa do painel. Sem endereço, mostra
 * um espaço reservado em vez de um mapa quebrado.
 */
export function MapaLocalizacao({
  endereco,
  ponto,
  className,
  alturaClassName = 'h-40',
}: {
  endereco?: string | null
  ponto?: Coordenadas | null
  className?: string
  /** Altura do mapa (classe Tailwind); padrão = a do site. */
  alturaClassName?: string
}) {
  const query = endereco?.trim()

  if (!query) {
    return (
      <div
        className={cn(
          'flex items-center justify-center rounded-xl border border-border bg-[repeating-linear-gradient(45deg,var(--surface-1)_0_10px,var(--surface-3)_10px_20px)] font-mono text-[10px] text-muted-2',
          alturaClassName,
          className,
        )}
      >
        [ endereço não configurado ]
      </div>
    )
  }

  return (
    <div className={cn('overflow-hidden rounded-xl border border-border', className)}>
      <iframe
        title={`Mapa — ${query}`}
        src={mapsEmbedSrc(query, ponto)}
        className={cn('block w-full', alturaClassName)}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
    </div>
  )
}
