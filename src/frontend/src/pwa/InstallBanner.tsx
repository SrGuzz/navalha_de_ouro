import { useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePwa } from './context'
import { conviteEmCooldown, dispensarConvite } from './cooldown'
import { IosInstallDialog } from './IosInstallDialog'

/**
 * Convite discreto (cartão no fluxo da página, não é modal nem fica por cima
 * de botões) na vitrine da barbearia. Aparece só quando dá para instalar e
 * some por 14 dias em "Agora não" — o prazo é por origem, ou seja, por barbearia.
 */
export function InstallBanner({ className }: { className?: string }) {
  const { modoInstalacao, instalar, nomeApp } = usePwa()
  const [dispensado, setDispensado] = useState(() => conviteEmCooldown())
  const [instrucoesIos, setInstrucoesIos] = useState(false)

  if (!modoInstalacao || dispensado) return null

  function agoraNao() {
    dispensarConvite()
    setDispensado(true)
  }

  function aoInstalar() {
    if (modoInstalacao === 'ios') setInstrucoesIos(true)
    else void instalar()
  }

  return (
    <>
      <section
        aria-label="Instalar aplicativo"
        className={cn('flex items-center gap-3 rounded-2xl border border-gold/30 bg-gold-soft p-3', className)}
      >
        <img src="/pwa-192x192.png?v=navalha-grade-2" alt="" width={40} height={40} className="size-10 flex-none rounded-xl" />
        <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-foreground/85">
          Instale o app{nomeApp ? ` da ${nomeApp}` : ''} e agende direto da tela inicial.
        </p>
        <button
          type="button"
          onClick={aoInstalar}
          className="flex-none rounded-lg bg-gold px-3 py-2 text-[12px] font-bold text-primary-foreground hover:bg-gold-hover"
        >
          Instalar
        </button>
        <button
          type="button"
          onClick={agoraNao}
          aria-label="Agora não"
          className="flex size-8 flex-none items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      </section>
      <IosInstallDialog open={instrucoesIos} onOpenChange={setInstrucoesIos} />
    </>
  )
}
