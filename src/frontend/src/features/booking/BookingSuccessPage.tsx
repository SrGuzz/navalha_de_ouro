import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { useBarbeiros, useServicos } from '@/features/catalogo/api'
import { formatarDiaLongo } from './days'
import { useBookingStore } from './store'

export function BookingSuccessPage() {
  const navigate = useNavigate()
  const { data: servicos = [] } = useServicos()
  const { data: barbeiros = [] } = useBarbeiros()
  const { servicoId, barbeiroId, dia, horario, formaPagamento } = useBookingStore()

  const servico = servicos.find((s) => s.id === servicoId)
  const barbeiro = barbeiros.find((b) => b.id === barbeiroId)
  const nomeBarbeiro = barbeiroId === 'any' ? 'Qualquer disponível' : (barbeiro?.nome ?? '—')
  const isPlano = formaPagamento === 'plano'
  const isLocal = formaPagamento === 'local'

  const titulo = isPlano ? 'Agendamento confirmado!' : isLocal ? 'Horário reservado!' : 'Pagamento confirmado! Agendamento garantido'
  const sub = isPlano
    ? 'Uso registrado no seu Plano Clube — 3 de 4 cortes deste ciclo.'
    : isLocal
      ? 'Você paga na barbearia. Cancelamentos com menos de 2h de antecedência podem gerar cobrança de sinal.'
      : 'Enviamos o comprovante e os detalhes por WhatsApp.'
  const pagLabel = isPlano ? 'Incluído no plano — R$ 0,00' : isLocal ? 'Na barbearia' : formaPagamento === 'cartao' ? 'Cartão de crédito' : 'PIX — pago'
  const pagCor = isPlano ? 'text-gold' : isLocal ? 'text-foreground/85' : 'text-green-soft'

  return (
    <div className="flex flex-col items-center px-6 pt-15 pb-10 text-center">
      <motion.div
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="flex size-21 items-center justify-center rounded-full border-2 border-green bg-green/10"
      >
        <Check className="size-9.5 text-green" strokeWidth={2.6} />
      </motion.div>
      <div className="mt-5 font-display text-[22px] text-ink">{titulo}</div>
      <div className="mt-1.5 max-w-70 text-[13px] leading-relaxed text-muted-foreground">{sub}</div>

      <div className="mt-6 flex w-full flex-col gap-2.5 rounded-xl border border-border bg-surface-2 p-4 text-left text-[13.5px]">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Serviço</span>
          <span className="font-semibold">{servico?.nome ?? '—'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Profissional</span>
          <span className="font-semibold">{nomeBarbeiro}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Data e horário</span>
          <span className="font-semibold">
            {dia ? formatarDiaLongo(dia) : '—'} · {horario}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Pagamento</span>
          <span className={`font-semibold ${pagCor}`}>{pagLabel}</span>
        </div>
      </div>

      <div className="mt-5 flex w-full flex-col gap-2.5">
        <button
          onClick={() => toast.success('Evento adicionado ao seu calendário')}
          className="rounded-xl bg-gold py-3.5 font-bold text-primary-foreground hover:bg-gold-hover"
        >
          Adicionar ao calendário
        </button>
        <button
          onClick={() => navigate('/conta')}
          className="rounded-xl border border-border py-3 text-foreground/85 hover:border-gold hover:text-gold"
        >
          Ver minha conta
        </button>
      </div>
    </div>
  )
}
