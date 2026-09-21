import { useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { usePlanos } from '@/features/catalogo/api'
import { useCliente } from '@/features/clientes/api'
import { formatBRL } from '@/lib/format'
import { useAuthStore } from '@/store/auth-store'
import { useAssinantes } from '@/features/assinaturas/api'
import { useBookingStore } from './store'

export function CheckoutSuccessPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { data: planos = [] } = usePlanos()
  const clienteId = useAuthStore((s) => s.cliente?.id)
  const { data: cliente } = useCliente(clienteId)
  const { data: assinaturas = [] } = useAssinantes()
  const resetBooking = useBookingStore((s) => s.reset)
  const assinatura = assinaturas.find((item) => item.status === 'ativo')
  const checkoutState = location.state as { planoId?: string; trocandoPlano?: boolean } | null
  const planoId = checkoutState?.planoId ?? assinatura?.planoId ?? cliente?.planoId
  const trocandoPlano = checkoutState?.trocandoPlano === true
  const plano = planos.find((p) => p.id === planoId)

  return (
    <div className="flex flex-col items-center px-6 pt-17.5 pb-10 text-center">
      <motion.div
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="flex size-21 items-center justify-center rounded-full border-2 border-gold bg-gold-soft font-display text-[34px] text-gold"
      >
        ★
      </motion.div>
      <div className="mt-5 font-display text-[22px] text-ink">
        {trocandoPlano ? 'Plano atualizado!' : 'Bem-vindo ao Clube!'}
      </div>
      <div className="mt-2 max-w-70 text-[13px] leading-relaxed text-muted-foreground">
        {trocandoPlano ? (
          <>
            Sua assinatura foi atualizada para o <b className="text-ink-gold">{plano?.nome ?? 'plano'}</b>.{' '}
          </>
        ) : (
          <>
            Sua assinatura do <b className="text-ink-gold">{plano?.nome ?? 'plano'}</b> está ativa.{' '}
          </>
        )}
        {plano?.servicosIncluidos.map((i) => `${i.quantidade}× ${i.servicoNome}`).join(' e ')} já disponíveis no seu
        ciclo.
      </div>

      <div className="mt-6 flex w-full flex-col gap-2.5 rounded-xl border border-border bg-surface-2 p-4 text-left text-[13.5px]">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Próxima cobrança</span>
          <span className="font-semibold">No próximo ciclo · {plano ? formatBRL(plano.precoMensal) : '—'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Cartão</span>
          <span className="font-semibold">
            {assinatura?.paymentMethod
              ? `${assinatura.paymentMethod.brand} •••• ${assinatura.paymentMethod.lastFour}`
              : 'Tokenizado com segurança no Asaas'}
          </span>
        </div>
      </div>

      <button
        onClick={() => {
          resetBooking()
          navigate('/agendar')
        }}
        className="mt-5 w-full rounded-xl bg-gold py-3.5 font-bold text-primary-foreground hover:bg-gold-hover"
      >
        Agendar meu primeiro corte
      </button>
      <button
        onClick={() => navigate('/conta')}
        className="mt-2.5 w-full rounded-xl border border-border py-3 text-foreground/85 hover:border-gold hover:text-gold"
      >
        Ir para minha conta
      </button>
    </div>
  )
}
