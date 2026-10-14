import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { useBarbeiros, useServicos } from '@/features/catalogo/api'
import { useBarbearia } from '@/features/configuracoes/api'
import { gerarLinkGoogleAgenda } from './calendar'
import { formatarDiaLongo } from './days'
import { useBookingStore } from './store'
import { montarSelecao } from './selecao'
import { resumoCancelamento } from '@/lib/politica'
import { useMembershipBenefit } from '@/features/assinaturas/api'

export function BookingSuccessPage() {
  const navigate = useNavigate()
  const { data: servicos = [] } = useServicos()
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: barbearia } = useBarbearia()
  const { servicoId, adicionais, barbeiroId, dia, horario, formaPagamento } = useBookingStore()
  const { data: beneficio } = useMembershipBenefit(
    formaPagamento === 'plano' ? servicoId : undefined,
    formaPagamento === 'plano' ? dia : undefined,
  )

  const selecao = montarSelecao(servicos, servicoId, adicionais)
  const servico = selecao.servico
  const barbeiro = barbeiros.find((b) => b.id === barbeiroId)
  const nomeBarbeiro = barbeiroId === 'any' ? 'Qualquer disponível' : (barbeiro?.nome ?? '—')
  const isPlano = formaPagamento === 'plano'
  // "pago" é APENAS PIX ou cartão — e só se chega a esta tela depois da
  // confirmação do backend (PixPage faz polling; CartaoPage só navega com o
  // pagamento `paid`). Qualquer outra forma (local, ou indefinido por navegação
  // direta) NÃO é pagamento: tratamos como reserva, para a UI nunca comunicar um
  // pagamento inexistente (P0/P5).
  const isPago = formaPagamento === 'pix' || formaPagamento === 'cartao'

  const titulo = isPlano
    ? 'Agendamento confirmado!'
    : isPago
      ? 'Pagamento confirmado! Agendamento garantido'
      : 'Horário reservado!'
  const sub = isPlano
    ? beneficio?.unlimited
      ? `Uso registrado no ${beneficio.planName ?? 'seu plano'} — benefício ilimitado neste ciclo.`
      : `Uso registrado no ${beneficio?.planName ?? 'seu plano'} — ${beneficio?.used ?? 1} de ${beneficio?.limit ?? '—'} uso(s) neste ciclo.`
    : isPago
      ? `Seu horário está garantido.${barbearia?.regras?.whatsappAtivo ? ' Você recebe um lembrete no WhatsApp antes do horário.' : ''} ${resumoCancelamento(barbearia?.regras)}`
      : `Você paga na barbearia. ${resumoCancelamento(barbearia?.regras)}`
  const pagLabel = isPlano
    ? `Incluído no ${beneficio?.planName ?? 'plano'} — R$ 0,00`
    : isPago
      ? `${formaPagamento === 'cartao' ? 'Cartão' : 'PIX'} — pago`
      : 'Na barbearia'
  const pagCor = isPlano ? 'text-gold' : isPago ? 'text-green-soft' : 'text-foreground/85'

  function adicionarAoCalendario() {
    // Precisa do serviço (duração) e do dia/horário para montar o evento.
    const inicio = dia && horario ? new Date(`${dia}T${horario}:00`) : null
    if (!servico || !inicio || Number.isNaN(inicio.getTime())) {
      toast.error('Não foi possível montar o evento — detalhes do agendamento indisponíveis.')
      return
    }

    const url = gerarLinkGoogleAgenda({
      titulo: `${selecao.nome} — ${barbearia?.nome ?? 'Barbearia'}`,
      inicio,
      duracaoMin: selecao.duracaoMin || 30,
      local: barbearia?.endereco?.trim() || undefined,
      descricao: `Profissional: ${nomeBarbeiro}\nPagamento: ${pagLabel}`,
    })
    // Abre direto a tela de "adicionar evento" do Google Agenda (aba nova).
    window.open(url, '_blank', 'noopener,noreferrer')
  }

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
          onClick={adicionarAoCalendario}
          className="rounded-xl bg-gold py-3.5 font-bold text-primary-foreground hover:bg-gold-hover"
        >
          Adicionar ao Google Agenda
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
