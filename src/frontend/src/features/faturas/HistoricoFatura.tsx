import { CheckCircle2, CircleAlert, CircleDot, History } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { InvoiceEvent } from './api'
import { descreverEvento } from './rotulos'

const SUCESSO = new Set(['payment_confirmed', 'method_changed', 'method_restored'])
const FALHA = new Set(['card_refused', 'method_change_failed', 'method_restore_failed', 'invoice_overdue'])

function quando(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/**
 * Histórico da fatura (trocas de forma, tentativas no cartão e confirmação do
 * provedor) — o mesmo nos painéis do dono e da plataforma. Cartão só com
 * bandeira e últimos 4.
 */
export function HistoricoFatura({ eventos }: { eventos: InvoiceEvent[] | undefined }) {
  if (!eventos || eventos.length === 0) return null

  return (
    <section aria-label="Histórico da fatura" className="rounded-xl border border-border bg-surface-1 p-3.5">
      <h3 className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
        <History className="size-3.5 text-gold" /> Histórico desta fatura
      </h3>
      <ol className="flex flex-col gap-2">
        {eventos.map((e, i) => {
          const Icone = SUCESSO.has(e.type) ? CheckCircle2 : FALHA.has(e.type) ? CircleAlert : CircleDot
          return (
            <li key={`${e.type}-${e.at}-${i}`} className="flex items-start gap-2 text-[12px]">
              <Icone
                aria-hidden
                className={cn(
                  'mt-px size-3.5 flex-none',
                  SUCESSO.has(e.type) ? 'text-green' : FALHA.has(e.type) ? 'text-red-soft' : 'text-muted-2',
                )}
              />
              <span className="min-w-0 flex-1 text-foreground/90">{descreverEvento(e)}</span>
              <time dateTime={e.at ?? undefined} className="flex-none text-[11px] text-muted-2 tabular-nums">{quando(e.at)}</time>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
