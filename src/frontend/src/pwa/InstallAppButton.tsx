import { useState } from 'react'
import { Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePwa } from './context'
import { IosInstallDialog } from './IosInstallDialog'

type Variante = 'menu' | 'linha' | 'botao'

/**
 * Opção permanente "Instalar aplicativo". Só aparece quando a instalação é
 * possível de verdade: Chromium com beforeinstallprompt (abre o prompt nativo
 * no clique) ou iPhone/iPad fora do modo instalado (abre as instruções do
 * Safari). Some quando já está instalado ou no site institucional.
 */
export function InstallAppButton({
  variante = 'botao',
  compacto = false,
  className,
}: {
  variante?: Variante
  /** Só o ícone (menu lateral recolhido). */
  compacto?: boolean
  className?: string
}) {
  const { modoInstalacao, instalar } = usePwa()
  const [instrucoesIos, setInstrucoesIos] = useState(false)

  if (!modoInstalacao) return null

  function aoClicar() {
    if (modoInstalacao === 'ios') setInstrucoesIos(true)
    else void instalar()
  }

  const estilos: Record<Variante, string> = {
    menu: 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[13.5px] text-foreground/80 transition-colors hover:bg-highlight-soft',
    linha: 'flex w-full items-center gap-3 rounded-xl border border-border bg-surface-2 px-4 py-3.5 text-left text-sm font-semibold text-ink hover:border-gold',
    botao: 'inline-flex items-center gap-2 rounded-lg bg-gold px-3.5 py-2 text-[13px] font-bold text-primary-foreground hover:bg-gold-hover',
  }

  return (
    <>
      <button
        type="button"
        onClick={aoClicar}
        className={cn(estilos[variante], className)}
        aria-label={compacto ? 'Instalar aplicativo' : undefined}
        title={compacto ? 'Instalar aplicativo' : undefined}
      >
        <Download className={cn('size-4 flex-none', variante !== 'botao' && 'text-gold')} strokeWidth={1.8} aria-hidden />
        {!compacto && <span>Instalar aplicativo</span>}
      </button>
      <IosInstallDialog open={instrucoesIos} onOpenChange={setInstrucoesIos} />
    </>
  )
}
