import { cn } from '@/lib/utils'

/** URL do mapa incorporável (iframe). `output=embed` dispensa chave de API. */
export function mapsEmbedSrc(endereco: string): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(endereco)}&output=embed`
}

/** URL que abre a rota "como chegar" até o endereço no app/site do Google Maps. */
export function mapsDirectionsUrl(endereco: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(endereco)}`
}

/**
 * Mapa incorporado centrado num endereço em texto — o mesmo endereço cadastrado
 * em Configurações › Dados da barbearia. Sem endereço, mostra um espaço
 * reservado em vez de um mapa quebrado.
 */
export function MapaLocalizacao({
  endereco,
  className,
}: {
  endereco?: string | null
  className?: string
}) {
  const query = endereco?.trim()

  if (!query) {
    return (
      <div
        className={cn(
          'flex h-40 items-center justify-center rounded-xl border border-border bg-[repeating-linear-gradient(45deg,var(--surface-1)_0_10px,var(--surface-3)_10px_20px)] font-mono text-[10px] text-muted-2',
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
        src={mapsEmbedSrc(query)}
        className="block h-40 w-full"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
    </div>
  )
}
