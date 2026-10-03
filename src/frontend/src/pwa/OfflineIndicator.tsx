import { useEffect, useRef, useState } from 'react'
import { WifiOff } from 'lucide-react'
import { useOnline } from './context'

/**
 * Aviso de conexão. Offline, deixa claro que agendar, pagar e mudar a conta
 * precisam de internet (essas ações ficam bloqueadas — nada é enfileirado).
 * Na volta da conexão as consultas são refeitas pelo React Query; nenhuma
 * ação é reenviada sozinha.
 */
export function OfflineIndicator() {
  const online = useOnline()
  const [voltou, setVoltou] = useState(false)
  const estavaOffline = useRef(!online)

  useEffect(() => {
    if (!online) {
      estavaOffline.current = true
      setVoltou(false)
      return
    }
    if (!estavaOffline.current) return
    estavaOffline.current = false
    setVoltou(true)
    const id = window.setTimeout(() => setVoltou(false), 3500)
    return () => window.clearTimeout(id)
  }, [online])

  if (online && !voltou) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-[210] flex justify-center px-3 pt-[max(8px,env(safe-area-inset-top))]"
    >
      <div className="flex max-w-[560px] items-start gap-2.5 rounded-xl border border-border bg-popover px-3.5 py-2.5 text-[12.5px] leading-snug text-foreground shadow-xl">
        {online ? (
          <span>Conexão restabelecida.</span>
        ) : (
          <>
            <WifiOff className="mt-0.5 size-4 flex-none text-amber" aria-hidden />
            <span>
              <strong className="font-semibold">Você está sem conexão.</strong> Agendamentos, pagamentos, assinaturas e
              alterações na conta precisam de internet e ficam bloqueados até a conexão voltar.
            </span>
          </>
        )}
      </div>
    </div>
  )
}
