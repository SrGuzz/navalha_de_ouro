import { motion, useReducedMotion, type Variants } from 'framer-motion'
import {
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  CreditCard,
  LayoutDashboard,
  Plus,
  Repeat,
  Users,
  Wallet,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { EASE } from '../hooks'
import { ENDERECO_EXEMPLO } from '../content'
import { MockAvatar, MockLabel, MockWindow, Pill, type Tom } from './mock'

/**
 * Painel da barbearia desenhado em HTML para o hero. As camadas (menu, números,
 * agenda, lista lateral e avisos flutuantes) entram em sequência. Dados de
 * exemplo — a legenda abaixo do mockup deixa isso explícito.
 */

const MENU = [
  { Icon: LayoutDashboard, label: 'Visão geral', ativo: true },
  { Icon: CalendarDays, label: 'Agenda' },
  { Icon: Users, label: 'Clientes' },
  { Icon: Repeat, label: 'Assinaturas' },
  { Icon: Wallet, label: 'Caixa' },
  { Icon: BarChart3, label: 'Relatórios' },
]

const KPIS = [
  { label: 'Faturamento hoje', valor: 'R$ 1.840', nota: '23 atendimentos' },
  { label: 'Ocupação', valor: '78%', nota: 'agenda do dia' },
  { label: 'Pagos online', valor: '14', nota: 'PIX e cartão' },
  { label: 'Assinantes', valor: '64', nota: 'planos ativos' },
]

interface Bloco {
  inicio: number // em horas a partir das 9h
  duracao: number
  cliente: string
  servico: string
  tom: Tom
  status: string
}

const AGENDA: { barbeiro: string; blocos: Bloco[] }[] = [
  {
    barbeiro: 'Rafael',
    blocos: [
      { inicio: 0, duracao: 1, cliente: 'Lucas A.', servico: 'Corte + barba', tom: 'green', status: 'Concluído' },
      { inicio: 1.5, duracao: 0.75, cliente: 'Pedro M.', servico: 'Corte', tom: 'gold', status: 'Confirmado' },
      { inicio: 3, duracao: 1, cliente: 'Mateus L.', servico: 'Corte + barba', tom: 'amber', status: 'Aguardando PIX' },
    ],
  },
  {
    barbeiro: 'Thiago',
    blocos: [
      { inicio: 0.5, duracao: 0.75, cliente: 'João V.', servico: 'Barba', tom: 'green', status: 'Concluído' },
      { inicio: 1.75, duracao: 1, cliente: 'Gabriel S.', servico: 'Corte', tom: 'blue', status: 'Em atendimento' },
      { inicio: 3.25, duracao: 0.75, cliente: 'André C.', servico: 'Corte', tom: 'gold', status: 'Confirmado' },
    ],
  },
  {
    barbeiro: 'Bruno',
    blocos: [
      { inicio: 0.25, duracao: 1, cliente: 'Felipe R.', servico: 'Pigmentação', tom: 'green', status: 'Concluído' },
      { inicio: 2, duracao: 0.75, cliente: 'Caio T.', servico: 'Corte', tom: 'gold', status: 'Confirmado' },
    ],
  },
]

const HORAS = ['09:00', '10:00', '11:00', '12:00', '13:00']
const ALTURA_HORA = 52

const camadas: Variants = {
  oculto: {},
  visivel: { transition: { staggerChildren: 0.07, delayChildren: 0.45 } },
}
const deEsquerda: Variants = {
  oculto: { opacity: 0, x: -14 },
  visivel: { opacity: 1, x: 0, transition: { duration: 0.6, ease: EASE } },
}
const deBaixo: Variants = {
  oculto: { opacity: 0, y: 14 },
  visivel: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE } },
}
const surge: Variants = {
  oculto: { opacity: 0, scale: 0.94 },
  visivel: { opacity: 1, scale: 1, transition: { duration: 0.5, ease: EASE } },
}

export function HeroDashboard() {
  const reduce = useReducedMotion()
  const initial = reduce ? false : 'oculto'

  return (
    <div className="relative" role="img" aria-label="Exemplo do painel da barbearia: faturamento do dia, ocupação, agenda por profissional e pagamentos confirmados.">
      <MockWindow url={`${ENDERECO_EXEMPLO}/admin`}>
        <motion.div className="flex" variants={camadas} initial={initial} animate="visivel">
          {/* Menu lateral */}
          <motion.aside variants={deEsquerda} className="hidden w-[188px] shrink-0 border-r border-white/[0.06] bg-[#0f1013] p-3 md:block">
            <div className="flex items-center gap-2 px-2 pt-1 pb-4">
              <span className="flex size-7 items-center justify-center rounded-lg bg-gold/15 font-display text-[13px] text-gold">S</span>
              <div className="min-w-0">
                <div className="truncate text-[12px] font-semibold text-[#eeece6]">Sua Barbearia</div>
                <div className="text-[10px] text-[#7d8088]">Unidade Centro</div>
              </div>
            </div>
            <ul className="space-y-0.5">
              {MENU.map(({ Icon, label, ativo }) => (
                <li
                  key={label}
                  className={cn(
                    'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px]',
                    ativo ? 'bg-white/[0.06] text-[#f3eedf]' : 'text-[#8b8e96]',
                  )}
                >
                  <Icon className={cn('size-3.5', ativo && 'text-gold')} aria-hidden />
                  {label}
                </li>
              ))}
            </ul>
          </motion.aside>

          <div className="min-w-0 flex-1 p-3.5 sm:p-5">
            <motion.div variants={deBaixo} className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[10.5px] text-[#7d8088]">Sábado</div>
                <div className="font-display text-[17px] text-[#f3eedf] sm:text-[19px]">Visão do dia</div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-2.5 py-1.5 text-[11px] font-semibold text-[#171409]">
                <Plus className="size-3" aria-hidden /> Novo agendamento
              </span>
            </motion.div>

            {/* Indicadores */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {KPIS.map((k) => (
                <motion.div key={k.label} variants={deBaixo} className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-3">
                  <div className="text-[10.5px] text-[#8b8e96]">{k.label}</div>
                  <div className="mt-1 text-[17px] font-semibold tracking-tight text-[#f3eedf] sm:text-[19px]">{k.valor}</div>
                  <div className="mt-0.5 text-[10px] text-[#6f727a]">{k.nota}</div>
                </motion.div>
              ))}
            </div>

            <div className="mt-3 grid gap-3 lg:grid-cols-[1.65fr_1fr]">
              {/* Agenda por profissional */}
              <motion.div variants={deBaixo} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="flex items-center justify-between">
                  <MockLabel>Agenda</MockLabel>
                  <span className="text-[10px] text-[#7d8088]">09:00 – 13:00</span>
                </div>
                <div className="mt-2.5 flex gap-2">
                  <div className="hidden w-9 shrink-0 sm:block" aria-hidden>
                    <div className="h-6" />
                    {HORAS.map((h) => (
                      <div key={h} className="text-[9.5px] text-[#6a6d75]" style={{ height: ALTURA_HORA }}>
                        {h}
                      </div>
                    ))}
                  </div>
                  {AGENDA.map((coluna, i) => (
                    <div key={coluna.barbeiro} className={cn('min-w-0 flex-1', i === 2 && 'hidden sm:block')}>
                      <div className="flex h-6 items-center gap-1.5 text-[10.5px] font-medium text-[#c9c8c2]">
                        <MockAvatar nome={coluna.barbeiro} className="size-4.5 text-[8px]" />
                        {coluna.barbeiro}
                      </div>
                      <div
                        className="relative rounded-lg bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_51px,rgba(255,255,255,0.05)_51px,rgba(255,255,255,0.05)_52px)]"
                        style={{ height: ALTURA_HORA * (HORAS.length - 1) }}
                      >
                        {coluna.blocos.map((b) => (
                          <motion.div
                            key={b.cliente}
                            variants={surge}
                            className={cn(
                              'absolute inset-x-0 overflow-hidden rounded-md border-l-2 px-1.5 py-1',
                              b.tom === 'green' && 'border-status-concluido-border bg-status-concluido-bg',
                              b.tom === 'gold' && 'border-status-confirmado-border bg-status-confirmado-bg',
                              b.tom === 'amber' && 'border-status-aguardando-border bg-status-aguardando-bg',
                              b.tom === 'blue' && 'border-status-andamento-border bg-status-andamento-bg',
                            )}
                            style={{ top: b.inicio * ALTURA_HORA + 1, height: b.duracao * ALTURA_HORA - 3 }}
                          >
                            <div className="truncate text-[10px] font-semibold text-[#ecebe6]">{b.cliente}</div>
                            <div className="truncate text-[9px] text-[#a9abb1]">{b.servico}</div>
                          </motion.div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>

              {/* Pagamentos e avisos */}
              <motion.div variants={deBaixo} className="hidden rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 sm:block">
                <MockLabel>Pagamentos de hoje</MockLabel>
                <ul className="mt-2.5 space-y-2">
                  {[
                    { nome: 'Lucas Andrade', valor: 'R$ 70,00', metodo: 'PIX', tom: 'green' as Tom, status: 'Pago' },
                    { nome: 'João Victor', valor: 'R$ 35,00', metodo: 'Cartão', tom: 'green' as Tom, status: 'Pago' },
                    { nome: 'Mateus Lima', valor: 'R$ 70,00', metodo: 'PIX', tom: 'amber' as Tom, status: 'Pendente' },
                    { nome: 'Felipe Rocha', valor: 'R$ 90,00', metodo: 'Plano', tom: 'gold' as Tom, status: 'Assinante' },
                  ].map((p) => (
                    <motion.li key={p.nome} variants={deBaixo} className="flex items-center gap-2.5 rounded-lg bg-white/[0.02] px-2 py-1.5">
                      <MockAvatar nome={p.nome} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] text-[#e4e2dc]">{p.nome}</div>
                        <div className="text-[9.5px] text-[#7d8088]">
                          {p.metodo} · {p.valor}
                        </div>
                      </div>
                      <Pill tom={p.tom}>{p.status}</Pill>
                    </motion.li>
                  ))}
                </ul>
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-white/[0.06] px-2.5 py-2 text-[10.5px] text-[#a9abb1]">
                  <Bell className="size-3.5 text-gold" aria-hidden />
                  8 lembretes de WhatsApp agendados para amanhã
                </div>
              </motion.div>
            </div>
          </div>
        </motion.div>
      </MockWindow>

      {/* Avisos flutuantes (camada de cima) — só onde há espaço sobrando. */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 1.5, duration: 0.7, ease: EASE }}
        className="absolute top-[47%] -right-8 hidden w-[230px] rounded-xl border border-white/[0.1] bg-[#15161a]/95 p-3 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)] backdrop-blur xl:block"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-status-concluido-bg text-status-concluido-text">
            <CreditCard className="size-4" aria-hidden />
          </span>
          <div>
            <div className="text-[11.5px] font-semibold text-[#eeece6]">PIX confirmado</div>
            <div className="text-[10.5px] text-[#8b8e96]">Corte + barba · R$ 70,00</div>
          </div>
          <Check className="ml-auto size-4 text-status-concluido-text" aria-hidden />
        </div>
      </motion.div>

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 1.9, duration: 0.7, ease: EASE }}
        className="absolute bottom-[12%] -left-8 hidden w-[250px] rounded-xl border border-white/[0.1] bg-[#15161a]/95 p-3 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)] backdrop-blur xl:block"
      >
        <div className="text-[10px] font-semibold tracking-[0.1em] text-[#7fcaa3] uppercase">WhatsApp</div>
        <div className="mt-1.5 rounded-lg rounded-tl-sm bg-[#1d2a22] px-2.5 py-2 text-[11px] leading-snug text-[#dfe9e2]">
          Oi, Pedro! Lembrete do seu horário amanhã às 10:30 com o Rafael.
        </div>
        <div className="mt-1 flex items-center justify-end gap-1 text-[9.5px] text-[#7d8088]">
          Enviado <CheckCheck className="size-3 text-[#6fb3e0]" aria-hidden />
        </div>
      </motion.div>
    </div>
  )
}
