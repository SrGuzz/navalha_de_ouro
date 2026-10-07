import { AlertTriangle, Users } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Aviso do limite de clientes do plano: aparece a partir de 90% de uso e, no
 * limite, explica que novos cadastros (painel e app) estão bloqueados.
 */
export function AvisoLimiteClientes({ uso }: { uso: { used: number; limit: number | null } | undefined }) {
  if (!uso || uso.limit === null || uso.limit <= 0) return null
  const lotado = uso.used >= uso.limit
  if (!lotado && uso.used < uso.limit * 0.9) return null

  const restantes = Math.max(0, uso.limit - uso.used)
  return (
    <div
      role="status"
      className={cn(
        'mb-3.5 flex items-start gap-3 rounded-xl border p-3.5 text-[13px]',
        lotado ? 'border-red/40 bg-red/10 text-red-soft' : 'border-amber/40 bg-amber/10 text-amber',
      )}
    >
      {lotado ? <AlertTriangle className="mt-0.5 size-4.5 shrink-0" /> : <Users className="mt-0.5 size-4.5 shrink-0" />}
      <div>
        <b className="font-semibold">
          {lotado
            ? `Limite de ${uso.limit.toLocaleString('pt-BR')} clientes do seu plano atingido.`
            : `${uso.used.toLocaleString('pt-BR')} de ${uso.limit.toLocaleString('pt-BR')} clientes do seu plano.`}
        </b>{' '}
        {lotado
          ? 'Novos cadastros pelo painel e pelo app estão bloqueados. Troque de plano para cadastrar mais clientes.'
          : `Restam ${restantes} ${restantes === 1 ? 'vaga' : 'vagas'}. Ao atingir o limite, novos cadastros ficam bloqueados até trocar de plano.`}
      </div>
    </div>
  )
}
