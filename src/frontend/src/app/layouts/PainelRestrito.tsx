import { useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'framer-motion'
import { Loader2, LogOut, Lock, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/store/auth-store'
import { logoutAdmin } from '@/features/auth/api'
import { mensagemRestricao, mensagemRestricaoDaRede } from '@/features/faturas/rotulos'
import type { BillingStatus } from '@/features/faturas/api'

const FATURAS = '/admin/faturas'

/** Sai do painel limpando sessão e cache (as query keys não são por tenant). */
function useSair() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const limparAdmin = useAuthStore((s) => s.clearAdmin)
  const [saindo, setSaindo] = useState(false)

  return {
    saindo,
    sair: async () => {
      if (saindo) return
      setSaindo(true)
      await logoutAdmin().catch(() => {})
      limparAdmin()
      qc.clear()
      navigate('/admin/login', { replace: true })
    },
  }
}

function BotaoSair() {
  const { sair, saindo } = useSair()
  return (
    <Button variant="outline" size="sm" onClick={() => void sair()} disabled={saindo} aria-busy={saindo || undefined}>
      {saindo ? <Loader2 className="size-3.5 animate-spin" /> : <LogOut className="size-3.5" />}
      Sair
    </Button>
  )
}

/**
 * Painel do DONO com a mensalidade em aberto: só a área de Faturas. Não monta
 * menu, topo, notificações nem dados da barbearia (todos bloqueados no backend)
 * — sem consultas inúteis nem "piscar" o painel completo. Qualquer outra rota do
 * /admin volta para Faturas (direto, sem loop: Faturas é a própria rota-alvo).
 */
export function PainelRestrito() {
  const location = useLocation()
  const nome = useAuthStore((s) => s.admin?.nome)

  if (location.pathname.replace(/\/+$/, '') !== FATURAS) {
    return <Navigate to={FATURAS} replace />
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 flex h-[58px] flex-none items-center gap-3 border-b border-border bg-surface-1 px-4 sm:px-6">
        <span className="flex size-8 items-center justify-center rounded-full border border-gold text-gold">
          <Lock className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold text-ink">Painel restrito</div>
          <div className="truncate text-[11.5px] text-muted-2">Regularize a mensalidade para liberar todas as áreas{nome ? ` · ${nome}` : ''}</div>
        </div>
        <BotaoSair />
      </header>
      <main className="min-w-0 flex-1 p-4 sm:p-5 lg:p-6.5">
        <Outlet />
      </main>
    </div>
  )
}

/** Equipe sem permissão financeira: aviso seguro, sem dados de cobrança. */
export function AvisoEquipe({ status, onVerificar, verificando }: { status: BillingStatus; onVerificar: () => void; verificando: boolean }) {
  const reduzir = useReducedMotion()
  const admin = status.reason === 'suspended_admin'

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <motion.div
        initial={reduzir ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        role="alert"
        className="w-full max-w-md rounded-2xl border border-border bg-surface-1 p-6 text-center"
      >
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full border border-gold/60 text-gold">
          <Lock className="size-5" />
        </div>
        <h1 className="font-display text-xl text-ink">Painel temporariamente indisponível</h1>
        <p className="mt-2 text-[13.5px] text-muted-foreground">
          {admin
            ? 'A conta da barbearia está suspensa pela plataforma. Avise o dono da barbearia.'
            : status.coberta
              ? `Há uma pendência na mensalidade da rede, paga pela matriz ${status.coberta}. Avise o dono da barbearia.`
              : 'Há uma pendência na mensalidade da barbearia. Peça ao dono para regularizar na área de Faturas.'}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="outline" size="sm" onClick={onVerificar} disabled={verificando}>
            <RefreshCw className={verificando ? 'size-3.5 animate-spin' : 'size-3.5'} />
            Verificar novamente
          </Button>
          <BotaoSair />
        </div>
      </motion.div>
    </div>
  )
}

/** Faixa no painel completo enquanto ainda há tolerância (só para o dono). */
export function AvisoTolerancia({ status }: { status: BillingStatus }) {
  const navigate = useNavigate()
  if (!status.canManage || (status.reason !== 'past_due_grace' && status.reason !== 'canceled_until_period_end')) return null
  const m = status.coberta ? mensagemRestricaoDaRede(status.reason, status.coberta) : mensagemRestricao(status.reason, status.graceEndsAt)

  return (
    <div role="status" className="flex flex-wrap items-center gap-2 border-b border-gold/30 bg-gold/5 px-4 py-2 text-[12.5px] sm:px-6">
      <span className="min-w-0 flex-1">
        <span className="font-semibold text-ink">{m.titulo}.</span> <span className="text-foreground/80">{m.texto}</span>
      </span>
      {status.reason === 'past_due_grace' && !status.coberta && (
        <Button size="xs" variant="outline" onClick={() => navigate(FATURAS)}>
          Ver faturas
        </Button>
      )}
    </div>
  )
}
