import { useState } from 'react'
import { toast } from 'sonner'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { PaymentInstructions } from './api'
import { formatarData } from './rotulos'

export function Copiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto)
          setCopiado(true)
          window.setTimeout(() => setCopiado(false), 2000)
        } catch {
          toast.error('Não foi possível copiar. Selecione o código e copie manualmente.')
        }
      }}
      aria-label={rotulo}
    >
      {copiado ? <Check className="size-3.5 text-green" /> : <Copy className="size-3.5" />}
      {copiado ? 'Copiado' : 'Copiar'}
    </Button>
  )
}

/** QR Code + PIX copia e cola da fatura. */
export function PainelPix({ pix }: { pix: NonNullable<PaymentInstructions['pix']> }) {
  return (
    <section aria-label="Pagar com PIX" className="rounded-xl border border-border bg-surface-1 p-3.5">
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
        {pix.qrCode && (
          <img src={`data:image/png;base64,${pix.qrCode}`} alt="QR Code PIX da fatura" className="size-36 flex-none rounded-lg bg-white p-1.5" />
        )}
        <div className="w-full min-w-0 flex-1">
          <div className="mb-1 text-[12px] text-muted-foreground">PIX copia e cola</div>
          <div className="max-h-20 overflow-y-auto rounded-lg border border-border bg-surface-3 p-2 font-mono text-[11px] break-all text-foreground/90">
            {pix.copyPaste}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-muted-2">{pix.expiresAt ? `Válido até ${formatarData(pix.expiresAt.slice(0, 10))}` : ''}</span>
            <Copiar texto={pix.copyPaste} rotulo="Copiar código PIX" />
          </div>
        </div>
      </div>
    </section>
  )
}

/** Linha digitável + PDF do boleto da fatura. */
export function PainelBoleto({ boleto }: { boleto: NonNullable<PaymentInstructions['boleto']> }) {
  return (
    <section aria-label="Pagar com boleto" className="rounded-xl border border-border bg-surface-1 p-3.5">
      <div className="mb-1 text-[12px] text-muted-foreground">Linha digitável</div>
      <div className="rounded-lg border border-border bg-surface-3 p-2 font-mono text-[11.5px] break-all">{boleto.digitableLine}</div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] text-muted-2">A confirmação do boleto leva até 3 dias úteis.</span>
        <div className="flex gap-2">
          <Copiar texto={boleto.digitableLine} rotulo="Copiar linha digitável" />
          {boleto.url && (
            <Button asChild size="sm" variant="outline">
              <a href={boleto.url} target="_blank" rel="noopener noreferrer">
                PDF <ExternalLink className="size-3.5" />
              </a>
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
