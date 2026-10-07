import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Barcode, ExternalLink, Loader2, QrCode } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { QueryError } from '@/components/shared/QueryError'
import { ApiError, mensagemErro } from '@/lib/http'
import { HistoricoFatura } from '@/features/faturas/HistoricoFatura'
import { PainelBoleto, PainelPix } from '@/features/faturas/InstrucoesPagamento'
import { formatarData, formatarValor, rotuloCartao, rotuloForma } from '@/features/faturas/rotulos'
import { getInvoice, offerInvoiceMethod } from './api'
import { StatusBadge } from './components'

/**
 * Detalhe de uma fatura SaaS no painel da plataforma: formas emitida, disponível
 * e paga (só do provedor), histórico e — para faturas em aberto — disponibilizar
 * PIX ou boleto na mesma cobrança, para enviar ao dono. Cartão é só pelo dono.
 */
export function InvoiceDetailDialog({ id, onOpenChange }: { id: string | null; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient()
  const [erro, setErro] = useState<string | null>(null)
  const enviando = useRef(false)
  const { data: f, isLoading, error, refetch } = useQuery({
    queryKey: ['platform', 'invoice', id],
    queryFn: () => getInvoice(id as string),
    enabled: !!id,
  })
  const oferecer = useMutation({
    mutationFn: (metodo: 'PIX' | 'BOLETO') => offerInvoiceMethod(id as string, metodo),
    meta: { erroTratado: true },
    onSettled: () => {
      enviando.current = false
      void qc.invalidateQueries({ queryKey: ['platform', 'invoice', id] })
      void qc.invalidateQueries({ queryKey: ['platform', 'invoices'] })
    },
  })

  function disponibilizar(metodo: 'PIX' | 'BOLETO') {
    if (enviando.current || oferecer.isPending) return
    enviando.current = true
    setErro(null)
    oferecer.mutate(metodo, {
      onSuccess: () => toast.success(metodo === 'PIX' ? 'PIX disponível nesta fatura.' : 'Boleto disponível nesta fatura.'),
      onError: (e) => setErro(e instanceof ApiError && [409, 422, 503].includes(e.status) ? e.message : mensagemErro(e)),
    })
  }

  const aberta = f && (f.status === 'pending' || f.status === 'expired')
  const verificando = f?.cardCharge === 'processing' || f?.cardCharge === 'verifying'

  return (
    <Dialog open={!!id} onOpenChange={(v) => !oferecer.isPending && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Fatura SaaS</DialogTitle>
          <DialogDescription>Status e forma paga vêm do provedor — não são editáveis aqui.</DialogDescription>
        </DialogHeader>

        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" /> Carregando…
          </div>
        )}
        {error && !f && <QueryError error={error} onRetry={() => void refetch()} />}

        {f && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-display text-2xl text-ink">{formatarValor(f.amount)}</div>
                <div className="text-[12.5px] text-muted-foreground">{f.tenantNome ?? f.tenantId}</div>
              </div>
              <StatusBadge status={f.status} />
            </div>

            <dl className="text-[13px]">
              {[
                ['Vencimento', formatarData(f.dueAt)],
                ['Emitida via', rotuloForma(f.issuedMethod)],
                ...(aberta ? [['Disponível agora', rotuloForma(f.availableMethod)]] : []),
                ...(f.status === 'paid'
                  ? [['Pago em', formatarData(f.paidAt)], ['Pago via', `${rotuloForma(f.paidMethod)}${f.paidCard ? ` (${rotuloCartao(f.paidCard)})` : ''}`]]
                  : []),
              ].map(([r, v]) => (
                <div key={r} className="flex justify-between gap-3 border-b border-border/60 py-2 last:border-none">
                  <dt className="text-muted-foreground">{r}</dt>
                  <dd className="text-right text-ink">{v}</dd>
                </div>
              ))}
            </dl>

            {verificando && (
              <p role="status" className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-[13px] text-sky-200">
                Há um pagamento no cartão em verificação nesta fatura. Aguarde a confirmação do provedor.
              </p>
            )}

            {aberta && !verificando && (
              <section aria-label="Disponibilizar forma de pagamento" className="flex flex-col gap-2.5">
                <div className="text-[12.5px] text-muted-foreground">
                  Disponibilizar nesta fatura (mesma cobrança; não muda a forma das próximas mensalidades):
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['PIX', 'BOLETO'] as const).map((m) => (
                    <Button
                      key={m}
                      variant="outline"
                      size="sm"
                      disabled={oferecer.isPending}
                      aria-busy={(oferecer.isPending && oferecer.variables === m) || undefined}
                      onClick={() => disponibilizar(m)}
                    >
                      {oferecer.isPending && oferecer.variables === m ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : m === 'PIX' ? (
                        <QrCode className="size-3.5" />
                      ) : (
                        <Barcode className="size-3.5" />
                      )}
                      {m === 'PIX' ? 'PIX' : 'Boleto'}
                    </Button>
                  ))}
                </div>
                {erro && <p role="alert" className="text-[12.5px] text-red-soft">{erro}</p>}
                {f.instructions.pix && <PainelPix pix={f.instructions.pix} />}
                {f.instructions.boleto && <PainelBoleto boleto={f.instructions.boleto} />}
              </section>
            )}

            {f.invoiceUrl && (
              <Button asChild variant="outline" className="self-start">
                <a href={f.invoiceUrl} target="_blank" rel="noopener noreferrer">
                  Fatura no provedor <ExternalLink className="size-3.5" />
                </a>
              </Button>
            )}

            <HistoricoFatura eventos={f.history} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
