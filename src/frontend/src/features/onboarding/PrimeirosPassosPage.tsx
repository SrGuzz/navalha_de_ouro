import { Link } from 'react-router-dom'
import {
  CalendarClock,
  Scissors,
  UserCog,
  MessageCircle,
  Wallet,
  Store,
  ArrowRight,
  Check,
  CircleDashed,
  PartyPopper,
} from 'lucide-react'
import { useAuthStore } from '@/store/auth-store'
import { cn } from '@/lib/utils'
import { useTenantReadiness, type TenantReadiness } from '@/features/configuracoes/api'

type CheckKey = keyof TenantReadiness['checks']

interface Passo {
  to: string
  icon: typeof CalendarClock
  titulo: string
  desc: string
  check: CheckKey
}

// Obrigatórios para receber agendamento (serviço + barbeiro + horário).
const OBRIGATORIOS: Passo[] = [
  { to: '/admin/configuracoes', icon: Store, titulo: 'Dados da barbearia', desc: 'Nome, contato e endereço que o cliente vê.', check: 'profile_configured' },
  { to: '/admin/configuracoes', icon: CalendarClock, titulo: 'Configurar horários', desc: 'Defina os dias e horários de funcionamento.', check: 'schedule_configured' },
  { to: '/admin/servicos', icon: Scissors, titulo: 'Cadastrar serviços', desc: 'Adicione os serviços e preços da sua barbearia.', check: 'has_active_service' },
  { to: '/admin/equipe', icon: UserCog, titulo: 'Cadastrar barbeiros', desc: 'Monte sua equipe e as escalas de trabalho.', check: 'has_active_barber' },
]

// Opcionais — não bloqueiam o agendamento.
const OPCIONAIS: Passo[] = [
  { to: '/admin/configuracoes', icon: MessageCircle, titulo: 'WhatsApp próprio', desc: 'Use seu número (opcional — a central já envia).', check: 'whatsapp_ready' },
  { to: '/admin/configuracoes', icon: Wallet, titulo: 'Pagamentos online', desc: 'Receba sinais e pagamentos via PIX (opcional).', check: 'payment_ready' },
]

function PassoItem({ passo, feito }: { passo: Passo; feito: boolean }) {
  const Icon = passo.icon
  return (
    <Link
      to={passo.to}
      aria-label={`${passo.titulo}${feito ? ' (concluído)' : ' (pendente)'}`}
      className={cn(
        'flex items-center gap-3.5 rounded-xl border p-4 transition-colors',
        feito ? 'border-green/40 bg-green/5' : 'border-border bg-surface-2 hover:border-gold/50',
      )}
    >
      <div
        className={cn(
          'flex size-9 flex-none items-center justify-center rounded-lg',
          feito ? 'bg-green/15' : 'bg-accent',
        )}
      >
        {feito ? (
          <Check className="size-4.5 text-green-soft" strokeWidth={2.2} />
        ) : (
          <Icon className="size-4.5 text-gold" strokeWidth={1.7} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn('font-medium', feito ? 'text-muted-foreground line-through' : 'text-ink')}>
          {passo.titulo}
        </div>
        <div className="text-[12.5px] text-muted-foreground">{passo.desc}</div>
      </div>
      {feito ? (
        <span className="flex-none text-[11px] font-bold tracking-wide text-green-soft uppercase">Feito</span>
      ) : (
        <ArrowRight className="size-4 flex-none text-muted-2" />
      )}
    </Link>
  )
}

export function PrimeirosPassosPage() {
  const admin = useAuthStore((s) => s.admin)
  const { data, isLoading } = useTenantReadiness()

  const checks = data?.checks
  const bookingReady = data?.bookingReady ?? false

  const feitosObrigatorios = OBRIGATORIOS.filter((p) => checks?.[p.check]).length
  const totalObrigatorios = OBRIGATORIOS.length

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl text-ink">
          Bem-vindo{admin ? `, ${admin.nome.split(' ')[0]}` : ''}! 🎉
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Vamos preparar sua barbearia. Complete os primeiros passos:
        </p>
      </div>

      {bookingReady && (
        <div className="mb-5 flex items-center gap-3 rounded-xl border border-green/40 bg-green/10 p-4">
          <PartyPopper className="size-5 flex-none text-green-soft" strokeWidth={1.8} />
          <div className="text-[13px] text-foreground">
            <span className="font-semibold">Sua barbearia já pode receber agendamentos!</span> Complete os itens
            opcionais quando quiser.
          </div>
        </div>
      )}

      {!isLoading && !bookingReady && (
        <div className="mb-4 text-[12.5px] font-semibold text-muted-foreground">
          Essenciais — {feitosObrigatorios} de {totalObrigatorios} concluídos
        </div>
      )}

      <div className="space-y-2.5">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3.5 rounded-xl border border-border bg-surface-2 p-4">
                <CircleDashed className="size-5 animate-spin text-muted-2" />
                <div className="text-[13px] text-muted-foreground">Carregando…</div>
              </div>
            ))
          : OBRIGATORIOS.map((p) => <PassoItem key={p.titulo} passo={p} feito={!!checks?.[p.check]} />)}
      </div>

      {!isLoading && (
        <>
          <div className="mt-6 mb-3 text-[12.5px] font-semibold text-muted-foreground">Opcionais</div>
          <div className="space-y-2.5">
            {OPCIONAIS.map((p) => (
              <PassoItem key={p.titulo} passo={p} feito={!!checks?.[p.check]} />
            ))}
          </div>
        </>
      )}

      <div className="mt-6 text-center">
        <Link to="/admin" className="text-sm text-gold">
          Ir para o painel →
        </Link>
      </div>
    </div>
  )
}
