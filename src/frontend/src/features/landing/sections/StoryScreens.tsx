import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useInView, useReducedMotion } from 'framer-motion'
import { CalendarCheck, Check, CheckCheck, Clock3, Loader2, QrCode, Repeat, Scissors } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { EtapaHistoriaId } from '../content'
import { EASE } from '../hooks'
import { MockAvatar, MockLabel, Pill } from '../components/mock'

/**
 * Telas da seção "do improviso ao controle". Cada etapa da história tem a sua;
 * todas são ilustrativas (role="img" com descrição) e entram com animação
 * curta quando aparecem.
 */

const DESCRICOES: Record<EtapaHistoriaId, string> = {
  antes: 'Antes: mensagens soltas no WhatsApp, caderno com dois clientes no mesmo horário e pagamento a conferir depois.',
  agenda: 'Agenda do dia com três profissionais lado a lado e os horários preenchidos.',
  cliente: 'Ficha do cliente com histórico de visitas, preferências de corte e uso do plano de assinatura.',
  pagamento: 'Cobrança por PIX passando de aguardando para pagamento confirmado.',
  confirmacao: 'Horário confirmado e lembrete enviado pelo WhatsApp.',
}

export function StoryScreen({ id }: { id: EtapaHistoriaId }) {
  return (
    <div
      role="img"
      aria-label={DESCRICOES[id]}
      className="relative h-[430px] overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0e0f12] p-5 shadow-[0_40px_100px_-40px_rgba(0,0,0,0.9)] sm:p-6"
    >
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute -top-24 -right-24 size-72 rounded-full blur-3xl',
          id === 'antes' ? 'bg-[#d9534f]/[0.07]' : 'bg-gold/[0.1]',
        )}
      />
      <div className="relative mb-4 flex items-center justify-between">
        <Pill tom={id === 'antes' ? 'neutral' : 'gold'}>{id === 'antes' ? 'Antes' : 'Com a plataforma'}</Pill>
        <span className="text-[10.5px] text-[#6f727a]">Exemplo</span>
      </div>
      <div className="relative">
        {id === 'antes' && <TelaAntes />}
        {id === 'agenda' && <TelaAgenda />}
        {id === 'cliente' && <TelaCliente />}
        {id === 'pagamento' && <TelaPagamento />}
        {id === 'confirmacao' && <TelaConfirmacao />}
      </div>
    </div>
  )
}

function Entra({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.55, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  )
}

function TelaAntes() {
  return (
    <div className="relative h-[340px]">
      <Entra className="absolute top-0 left-0 w-[64%] -rotate-2">
        <div className="rounded-2xl rounded-tl-sm bg-[#1d2a22] px-3.5 py-2.5 text-[12.5px] text-[#dfe9e2]">
          Tem horário amanhã à tarde?
          <div className="mt-1 text-right text-[9.5px] text-[#8fa699]">18:42</div>
        </div>
      </Entra>
      <Entra delay={0.1} className="absolute top-[70px] right-0 w-[58%] rotate-[2.5deg]">
        <div className="rounded-2xl rounded-tr-sm bg-[#22232a] px-3.5 py-2.5 text-[12.5px] text-[#d9dae0]">
          Vou ver aqui e te falo 👍
          <div className="mt-1 text-right text-[9.5px] text-[#8b8e96]">19:15</div>
        </div>
      </Entra>
      <Entra delay={0.2} className="absolute top-[150px] left-[4%] w-[62%] rotate-[1.5deg]">
        <div className="rounded-xl border border-[#3a3528] bg-[#1b1912] p-3.5 font-display text-[14px] leading-7 text-[#d8cfae]">
          <div>Sáb</div>
          <div>14h — Mateus</div>
          <div className="text-[#e79490]">15h — Pedro / João ??</div>
          <div className="line-through decoration-[#e79490]/70">16h — Caio</div>
        </div>
      </Entra>
      <Entra delay={0.3} className="absolute right-[2%] bottom-2 w-[44%] -rotate-3">
        <div className="rounded-lg bg-[#e2c873] px-3 py-2.5 text-[12px] leading-snug font-medium text-[#2b2410] shadow-lg">
          PIX do Pedro? Conferir no extrato depois
        </div>
      </Entra>
    </div>
  )
}

const AGENDA_HISTORIA = [
  { nome: 'Rafael', blocos: [{ t: 0, h: 1, c: 'Mateus L.', s: 'Corte + barba' }, { t: 1.25, h: 0.75, c: 'Pedro M.', s: 'Corte' }, { t: 2.5, h: 1, c: 'Lucas A.', s: 'Corte + barba' }] },
  { nome: 'Thiago', blocos: [{ t: 0.5, h: 0.75, c: 'João V.', s: 'Barba' }, { t: 1.5, h: 1, c: 'Gabriel S.', s: 'Corte' }, { t: 2.75, h: 0.75, c: 'André C.', s: 'Corte' }] },
  { nome: 'Bruno', blocos: [{ t: 0, h: 0.75, c: 'Caio T.', s: 'Corte' }, { t: 1, h: 1, c: 'Felipe R.', s: 'Pigmentação' }] },
]

function TelaAgenda() {
  const reduce = useReducedMotion()
  const H = 74
  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <MockLabel>Sábado</MockLabel>
          <div className="mt-0.5 font-display text-[18px] text-[#f3eedf]">Agenda do dia</div>
        </div>
        <Pill tom="green" icon={<Check className="size-3" aria-hidden />}>
          Sem conflitos
        </Pill>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {AGENDA_HISTORIA.map((col, ci) => (
          <div key={col.nome}>
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-[#c9c8c2]">
              <MockAvatar nome={col.nome} className="size-5 text-[8px]" />
              {col.nome}
            </div>
            <div className="relative h-[270px] rounded-lg bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_73px,rgba(255,255,255,0.05)_73px,rgba(255,255,255,0.05)_74px)]">
              {col.blocos.map((b, bi) => (
                <motion.div
                  key={b.c}
                  initial={reduce ? false : { opacity: 0, scale: 0.9 }}
                  whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.45, ease: EASE, delay: 0.1 + (ci * 3 + bi) * 0.07 }}
                  className="absolute inset-x-0 rounded-md border-l-2 border-status-confirmado-border bg-status-confirmado-bg px-2 py-1.5"
                  style={{ top: b.t * H + 1, height: b.h * H - 4 }}
                >
                  <div className="truncate text-[11px] font-semibold text-[#ecebe6]">{b.c}</div>
                  <div className="truncate text-[10px] text-[#b5b2a5]">{b.s}</div>
                </motion.div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function TelaCliente() {
  return (
    <div className="space-y-3">
      <Entra className="flex items-center gap-3.5">
        <MockAvatar nome="Lucas Andrade" className="size-12 text-[14px]" />
        <div>
          <div className="text-[16px] font-semibold text-[#f3eedf]">Lucas Andrade</div>
          <div className="text-[11.5px] text-[#8b8e96]">14 visitas · última há 18 dias</div>
        </div>
        <Pill tom="gold" className="ml-auto" icon={<Repeat className="size-3" aria-hidden />}>
          Assinante
        </Pill>
      </Entra>
      <Entra delay={0.08} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <MockLabel>Preferências</MockLabel>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {['Degradê baixo', 'Máquina 1 nas laterais', 'Barba desenhada'].map((p) => (
            <span key={p} className="rounded-md bg-white/[0.05] px-2 py-1 text-[11.5px] text-[#d4d3cd]">
              {p}
            </span>
          ))}
        </div>
      </Entra>
      <Entra delay={0.16} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <div className="flex items-center justify-between">
          <MockLabel>Plano Clube Mensal</MockLabel>
          <span className="text-[11px] text-[#a9abb1]">2 de 4 cortes</span>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#b8901d] to-[#e8c85a]" />
        </div>
      </Entra>
      <Entra delay={0.24} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <MockLabel>Últimas visitas</MockLabel>
        <ul className="mt-2 space-y-1.5 text-[11.5px]">
          {[
            ['12/09', 'Corte + barba', 'Thiago'],
            ['22/08', 'Corte', 'Thiago'],
          ].map(([data, servico, quem]) => (
            <li key={data} className="flex items-center gap-2 text-[#c9c8c2]">
              <Scissors className="size-3 text-[#7d8088]" aria-hidden />
              <span className="w-10 text-[#8b8e96]">{data}</span>
              {servico}
              <span className="ml-auto text-[#8b8e96]">{quem}</span>
            </li>
          ))}
        </ul>
      </Entra>
    </div>
  )
}

/** QR code decorativo, determinístico (mesmo desenho sempre). */
function QrDecorativo() {
  const n = 21
  const cells: { x: number; y: number }[] = []
  let seed = 7
  const finder = (x: number, y: number) =>
    [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ].some(([fx, fy]) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      seed = (seed * 9301 + 49297) % 233280
      if (!finder(x, y) && seed / 233280 > 0.52) cells.push({ x, y })
    }
  }
  const quadro = (fx: number, fy: number) => (
    <g key={`${fx}-${fy}`}>
      <rect x={fx + 0.5} y={fy + 0.5} width={6} height={6} fill="none" stroke="#111" strokeWidth={1} />
      <rect x={fx + 2} y={fy + 2} width={3} height={3} fill="#111" />
    </g>
  )
  return (
    <svg viewBox={`-1 -1 ${n + 2} ${n + 2}`} className="size-full" aria-hidden>
      <rect x={-1} y={-1} width={n + 2} height={n + 2} fill="#f4f1e8" rx={1.5} />
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill="#111" />
      ))}
      {quadro(0, 0)}
      {quadro(n - 7, 0)}
      {quadro(0, n - 7)}
    </svg>
  )
}

function TelaPagamento() {
  const ref = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  const visivel = useInView(ref, { once: true, margin: '-20% 0px' })
  const [pago, setPago] = useState(false)

  useEffect(() => {
    if (!visivel || reduce) return
    const id = window.setTimeout(() => setPago(true), 1700)
    return () => window.clearTimeout(id)
  }, [visivel, reduce])

  const confirmado = pago || !!reduce

  return (
    <div ref={ref} className="space-y-3">
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[14px] font-semibold text-[#f3eedf]">Corte + barba</div>
            <div className="mt-0.5 text-[11.5px] text-[#8b8e96]">Sábado, 15:00 · com Thiago</div>
          </div>
          <div className="text-right">
            <div className="text-[10.5px] text-[#8b8e96]">Total</div>
            <div className="text-[17px] font-semibold text-[#f3eedf]">R$ 70,00</div>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1 text-[12px] font-medium">
        <span className="flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.08] py-2 text-[#f3eedf]">
          <QrCode className="size-3.5" aria-hidden /> PIX
        </span>
        <span className="flex items-center justify-center py-2 text-[#8b8e96]">Cartão</span>
      </div>
      <div className="flex items-center gap-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <div className="relative size-[104px] shrink-0 overflow-hidden rounded-lg">
          <QrDecorativo />
          <motion.div
            aria-hidden
            initial={false}
            animate={{ opacity: confirmado ? 1 : 0 }}
            transition={{ duration: 0.4 }}
            className="absolute inset-0 flex items-center justify-center bg-[#0e0f12]/80"
          >
            <span className="flex size-11 items-center justify-center rounded-full bg-status-concluido-border text-white">
              <Check className="size-6" />
            </span>
          </motion.div>
        </div>
        <div className="min-w-0">
          <motion.div key={confirmado ? 'ok' : 'pendente'} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            {confirmado ? (
              <Pill tom="green" icon={<Check className="size-3" aria-hidden />}>
                Pagamento confirmado
              </Pill>
            ) : (
              <Pill tom="amber" icon={<Loader2 className="size-3 animate-spin" aria-hidden />}>
                Aguardando pagamento
              </Pill>
            )}
          </motion.div>
          <p className="mt-2 text-[11.5px] leading-snug text-[#8b8e96]">
            {confirmado ? 'Baixa automática na agenda e no caixa.' : 'O cliente paga pelo app do banco.'}
          </p>
        </div>
      </div>
    </div>
  )
}

function TelaConfirmacao() {
  return (
    <div className="space-y-3">
      <Entra className="flex items-center gap-3 rounded-xl border border-status-concluido-border/40 bg-status-concluido-bg p-3.5">
        <span className="flex size-10 items-center justify-center rounded-full bg-status-concluido-border text-white">
          <CalendarCheck className="size-5" aria-hidden />
        </span>
        <div>
          <div className="text-[14px] font-semibold text-[#eaf5ee]">Horário confirmado</div>
          <div className="text-[11.5px] text-[#a9cdb7]">Sábado, 15:00 · Corte + barba · Thiago</div>
        </div>
      </Entra>
      <Entra delay={0.15} className="rounded-xl border border-white/[0.06] bg-[#0b141a] p-3.5">
        <div className="flex items-center gap-2 text-[11px] text-[#8fa699]">
          <span className="size-2 rounded-full bg-[#3fa96f]" aria-hidden /> WhatsApp
        </div>
        <div className="mt-2.5 max-w-[88%] rounded-xl rounded-tl-sm bg-[#1d2a22] px-3 py-2.5 text-[12.5px] leading-snug text-[#dfe9e2]">
          Oi, Lucas! Seu horário está confirmado: sábado às 15:00 com o Thiago. Até lá!
          <div className="mt-1 flex items-center justify-end gap-1 text-[9.5px] text-[#8fa699]">
            14:02 <CheckCheck className="size-3 text-[#6fb3e0]" aria-hidden />
          </div>
        </div>
      </Entra>
      <Entra delay={0.3} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <Clock3 className="size-4 text-gold" aria-hidden />
        <div className="text-[12px] text-[#c9c8c2]">Lembrete na véspera</div>
        <Pill tom="gold" className="ml-auto">
          Agendado
        </Pill>
      </Entra>
    </div>
  )
}
