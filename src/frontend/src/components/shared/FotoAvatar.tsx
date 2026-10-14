import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Camera, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { FotoInvalida, reduzirFoto } from '@/lib/foto'
import { mensagemErro } from '@/lib/http'
import { cn } from '@/lib/utils'

/**
 * Conteúdo do círculo de avatar: a foto (enviada ou do Google) ou, sem ela ou
 * se não carregar, as iniciais. O círculo (tamanho, borda, cor) é de quem usa.
 */
export function ConteudoDoAvatar({ fotoUrl, children }: { fotoUrl?: string | null; children: ReactNode }) {
  const [falhou, setFalhou] = useState<string | null>(null)
  if (!fotoUrl || falhou === fotoUrl) return <>{children}</>
  return (
    <img
      src={fotoUrl}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFalhou(fotoUrl)}
      className="size-full rounded-[inherit] object-cover"
    />
  )
}

/**
 * Avatar com troca de foto: toque na câmera para escolher uma imagem (o
 * navegador reduz antes de enviar) e "Remover foto" para voltar à do Google ou
 * às iniciais.
 */
export function FotoEditavel({
  nome,
  fotoUrl,
  fotoPropria,
  iniciais,
  className,
  style,
  onEnviar,
  onRemover,
  pendente = false,
}: {
  nome: string
  fotoUrl?: string | null
  fotoPropria?: boolean
  iniciais: ReactNode
  /** Classes do círculo (tamanho, borda, cor do texto). */
  className: string
  style?: CSSProperties
  onEnviar: (imagem: string) => Promise<unknown>
  onRemover: () => Promise<unknown>
  pendente?: boolean
}) {
  const entrada = useRef<HTMLInputElement>(null)
  const [preparando, setPreparando] = useState(false)
  const ocupado = pendente || preparando

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return
    setPreparando(true)
    try {
      await onEnviar(await reduzirFoto(arquivo))
      toast.success('Foto atualizada.')
    } catch (e) {
      toast.error(e instanceof FotoInvalida ? e.message : mensagemErro(e))
    } finally {
      setPreparando(false)
      if (entrada.current) entrada.current.value = ''
    }
  }

  async function remover() {
    try {
      await onRemover()
      toast.success('Foto removida.')
    } catch (e) {
      toast.error(mensagemErro(e))
    }
  }

  return (
    <div className="flex flex-none flex-col items-center gap-1">
      <div className="relative">
        <div className={cn('flex items-center justify-center overflow-hidden rounded-full', className)} style={style}>
          <ConteudoDoAvatar fotoUrl={fotoUrl}>{iniciais}</ConteudoDoAvatar>
        </div>
        <button
          type="button"
          onClick={() => entrada.current?.click()}
          disabled={ocupado}
          aria-label={`Trocar a foto de ${nome}`}
          title="Trocar foto"
          className="absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full border border-border bg-surface-1 text-foreground shadow hover:border-gold hover:text-gold disabled:opacity-60"
        >
          {ocupado ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Camera className="size-3.5" aria-hidden />}
        </button>
        <input
          ref={entrada}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => void escolher(e.target.files?.[0])}
        />
      </div>
      {fotoPropria && (
        <button type="button" onClick={() => void remover()} disabled={ocupado} className="text-[11px] text-muted-foreground hover:text-red-soft hover:underline">
          Remover foto
        </button>
      )}
    </div>
  )
}
