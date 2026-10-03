import { useRef, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, CheckCheck, CreditCard, Loader2, MousePointer2, QrCode, Repeat, UserPlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { RecursoId } from '../content'
import { ENDERECO_EXEMPLO } from '../content'
import { EASE, useLoopInView } from '../hooks'
import { MockAvatar, MockLabel, Pill } from '../components/mock'

/**
 * Mini-telas animadas dos cards de recurso. Cada animação demonstra o recurso
 * (e não é enfeite): o horário sendo reservado, o pagamento confirmando, o
 * lembrete saindo. Rodam em loop só enquanto o card está visível; com animação
 * reduzida mostram direto o estado final.
 */

const DESCRICOES: Record<RecursoId, string> = {
  agendamento: 'Cliente escolhendo o horário das 15:00 e o agendamento aparecendo na agenda do profissional.',
  pagamentos: 'Cobrança passando de pendente para confirmada, por PIX ou cartão.',
  equipe: 'Atendimentos e comissão de cada profissional da equipe.',
  planos: 'Novo cliente entrando no plano de assinatura mensal.',
  whatsapp: 'Lembrete de horário sendo enviado e entregue pelo WhatsApp.',
  relatorios: 'Gráfico de faturamento da semana e caixa do dia.',
  site: 'Site próprio da barbearia, com endereço exclusivo e botão de agendar.',
  admin: 'Painel central com as barbearias da plataforma e a ativação automática de uma nova conta.',
}

export function FeatureVisual({ id }: { id: RecursoId }) {
  return (
    <div role="img" aria-label={DESCRICOES[id]} className="h-full">
      {id === 'agendamento' && <VisualAgendamento />}
      {id === 'pagamentos' && <VisualPagamentos />}
      {id === 'equipe' && <VisualEquipe />}
      {id === 'planos' && <VisualPlanos />}
      {id === 'whatsapp' && <VisualWhatsapp />}
      {id === 'relatorios' && <VisualRelatorios />}
      {id === 'site' && <VisualSite />}
      {id === 'admin' && <VisualAdmin />}
    </div>
  )
}

function Painel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-xl border border-white/[0.07] bg-[#0c0d10] p-3.5', className)}>{children}</div>
}

const HORARIOS = ['09:00', '10:30', '11:15', '14:00', '15:00', '16:30']

function VisualAgendamento() {
  const ref = useRef<HTMLDivElement>(null)
  const passo = useLoopInView(ref, 3, 1900, 2)
  const reduce = useReducedMotion()
  const escolhido = passo >= 1

  return (
    <div ref={ref} className="grid h-full gap-3 @md:grid-cols-[1.1fr_1fr]">
      <Painel>
        <MockLabel>Escolha um horário · sábado</MockLabel>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {HORARIOS.map((h) => {
            const alvo = h === '15:00'
            return (
              <span
                key={h}
                className={cn(
                  'relative rounded-lg border py-2 text-center text-[12px] font-medium transition-colors duration-500',
                  alvo && escolhido
                    ? 'border-gold bg-gold text-[#171409]'
                    : 'border-white/[0.08] bg-white/[0.02] text-[#c9c8c2]',
                )}
              >
                {h}
                {alvo && !reduce && (
                  <motion.span
                    aria-hidden
                    className="absolute top-1/2 left-1/2 text-[#f3eedf]"
                    initial={false}
                    animate={passo === 0 ? { x: -70, y: 34, opacity: 0.5 } : { x: 6, y: 2, opacity: 1 }}
                    transition={{ duration: 0.8, ease: EASE }}
                  >
                    <MousePointer2 className="size-4 fill-[#f3eedf] drop-shadow" />
                  </motion.span>
                )}
              </span>
            )
          })}
        </div>
      </Painel>
      <Painel className="hidden @md:block">
        <div className="flex items-center gap-2">
          <MockAvatar nome="Thiago" className="size-5 text-[8px]" />
          <MockLabel className="text-[#c9c8c2]">Agenda · Thiago</MockLabel>
        </div>
        <div className="mt-3 space-y-1.5">
          <div className="flex h-[30px] items-center rounded-md border-l-2 border-status-concluido-border bg-status-concluido-bg px-2 text-[11px] text-[#d9eadf]">
            14:00 · João V. — Barba
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {escolhido ? (
              <motion.div
                key="novo"
                initial={reduce ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.45, ease: EASE }}
                className="flex h-[30px] items-center justify-between gap-2 rounded-md border-l-2 border-status-confirmado-border bg-status-confirmado-bg px-2 text-[11px] text-[#f0e4bc]"
              >
                <span className="truncate">15:00 · Lucas A. — Corte + barba</span>
                {passo === 2 && <Pill tom="gold">Novo</Pill>}
              </motion.div>
            ) : (
              <motion.div
                key="livre"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex h-[30px] items-center rounded-md border border-dashed border-white/[0.08] px-2 text-[11px] text-[#6f727a]"
              >
                15:00 · livre
              </motion.div>
            )}
          </AnimatePresence>
          <div className="flex h-[30px] items-center rounded-md border border-dashed border-white/[0.08] px-2 text-[11px] text-[#6f727a]">16:30 · livre</div>
        </div>
      </Painel>
    </div>
  )
}

function VisualPagamentos() {
  const ref = useRef<HTMLDivElement>(null)
  const passo = useLoopInView(ref, 4, 1700, 1)
  const cartao = passo >= 2
  const pago = passo % 2 === 1

  return (
    <div ref={ref} className="h-full">
      <Painel className="h-full">
        <div className="flex items-center justify-between">
          <MockLabel>Cobrança</MockLabel>
          <span className="flex items-center gap-1 text-[11px] text-[#a9abb1]">
            {cartao ? <CreditCard className="size-3.5" aria-hidden /> : <QrCode className="size-3.5" aria-hidden />}
            {cartao ? 'Cartão' : 'PIX'}
          </span>
        </div>
        <div className="mt-3 text-[22px] font-semibold tracking-tight text-[#f3eedf]">R$ 70,00</div>
        <div className="text-[11px] text-[#8b8e96]">Corte + barba · sábado, 15:00</div>
        <div className="mt-4 h-7">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={pago ? 'pago' : 'pendente'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3 }}>
              {pago ? (
                <Pill tom="green" icon={<Check className="size-3" aria-hidden />}>
                  Confirmado
                </Pill>
              ) : (
                <Pill tom="amber" icon={<Loader2 className="size-3 animate-spin" aria-hidden />}>
                  Pendente
                </Pill>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </Painel>
    </div>
  )
}

const EQUIPE = [
  { nome: 'Rafael', funcao: 'Barbeiro', atend: 0.92, comissao: 'R$ 2.410' },
  { nome: 'Thiago', funcao: 'Barbeiro', atend: 0.78, comissao: 'R$ 2.060' },
  { nome: 'Bruno', funcao: 'Gerente', atend: 0.55, comissao: 'R$ 1.380' },
]

const BARRA = 'h-full origin-left rounded-full bg-gradient-to-r from-[#b8901d] to-[#e8c85a]'

function VisualEquipe() {
  const reduce = useReducedMotion()
  return (
    <Painel className="h-full">
      <div className="flex items-center justify-between">
        <MockLabel>Equipe · setembro</MockLabel>
        <MockLabel>Comissão</MockLabel>
      </div>
      <ul className="mt-3 space-y-3">
        {EQUIPE.map((p, i) => (
          <li key={p.nome} className="flex items-center gap-2.5">
            <MockAvatar nome={p.nome} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11.5px] text-[#e4e2dc]">
                {p.nome} <span className="text-[10px] text-[#6f727a]">{p.funcao}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                {reduce ? (
                  <div className={BARRA} style={{ transform: `scaleX(${p.atend})` }} />
                ) : (
                  <motion.div
                    className={BARRA}
                    initial={{ scaleX: 0 }}
                    whileInView={{ scaleX: p.atend }}
                    viewport={{ once: true }}
                    transition={{ duration: 1, ease: EASE, delay: 0.15 + i * 0.12 }}
                  />
                )}
              </div>
            </div>
            <span className="text-[11.5px] font-medium text-[#d4d3cd] tabular-nums">{p.comissao}</span>
          </li>
        ))}
      </ul>
    </Painel>
  )
}

function VisualPlanos() {
  const ref = useRef<HTMLDivElement>(null)
  const passo = useLoopInView(ref, 2, 2300, 1)
  const reduce = useReducedMotion()
  const membros = ['Lucas A.', 'Felipe R.']

  return (
    <div ref={ref} className="h-full">
      <Painel className="h-full">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#f3eedf]">
              <Repeat className="size-3.5 text-gold" aria-hidden /> Clube Mensal
            </div>
            <div className="text-[11px] text-[#8b8e96]">4 cortes por mês · R$ 99/mês</div>
          </div>
        </div>
        <ul className="mt-3 space-y-1.5">
          {membros.map((m) => (
            <li key={m} className="flex items-center gap-2 rounded-lg bg-white/[0.02] px-2 py-1.5 text-[11.5px] text-[#c9c8c2]">
              <MockAvatar nome={m} className="size-5 text-[8px]" />
              {m}
              <span className="ml-auto text-[10px] text-[#7fcaa3]">Em dia</span>
            </li>
          ))}
          <motion.li
            initial={false}
            animate={passo === 1 ? { opacity: 1, x: 0 } : { opacity: 0, x: -14 }}
            transition={{ duration: reduce ? 0 : 0.45, ease: EASE }}
            className="flex items-center gap-2 rounded-lg border border-gold/40 bg-gold/[0.08] px-2 py-1.5 text-[11.5px] text-[#f0e4bc]"
          >
            <UserPlus className="size-3.5" aria-hidden /> Pedro M. entrou no plano
          </motion.li>
        </ul>
      </Painel>
    </div>
  )
}

function VisualWhatsapp() {
  const ref = useRef<HTMLDivElement>(null)
  const passo = useLoopInView(ref, 3, 1500, 2)

  return (
    <div ref={ref} className="h-full">
      <div className="h-full rounded-xl border border-white/[0.07] bg-[#0b141a] p-3.5">
        <div className="flex items-center gap-2 text-[11px] text-[#8fa699]">
          <span className="size-2 rounded-full bg-[#3fa96f]" aria-hidden /> Lembrete automático
        </div>
        <div className="mt-3 flex justify-end">
          <AnimatePresence mode="wait" initial={false}>
            {passo === 0 ? (
              <motion.div
                key="digitando"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex gap-1 rounded-xl rounded-tr-sm bg-[#144d37] px-3 py-3"
              >
                {[0, 1, 2].map((d) => (
                  <motion.span
                    key={d}
                    className="size-1.5 rounded-full bg-[#a8d8bf]"
                    animate={{ opacity: [0.3, 1, 0.3] }}
                    transition={{ duration: 1, repeat: Infinity, delay: d * 0.15 }}
                  />
                ))}
              </motion.div>
            ) : (
              <motion.div
                key="mensagem"
                initial={{ opacity: 0, y: 8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35, ease: EASE }}
                className="max-w-[92%] rounded-xl rounded-tr-sm bg-[#144d37] px-3 py-2.5 text-[12px] leading-snug text-[#e6f3ec]"
              >
                Oi, Lucas! Lembrete: amanhã às 15:00 com o Thiago. Responda 1 para confirmar.
                <span className="mt-1 flex items-center justify-end gap-1 text-[9.5px] text-[#a8d8bf]">
                  09:00
                  {passo === 1 ? <Check className="size-3" aria-hidden /> : <CheckCheck className="size-3 text-[#6fc3ff]" aria-hidden />}
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

const SEMANAS = [
  [0.45, 0.6, 0.5, 0.72, 0.84, 1, 0.38],
  [0.52, 0.48, 0.66, 0.7, 0.9, 0.96, 0.44],
]
const DIAS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']

function VisualRelatorios() {
  const ref = useRef<HTMLDivElement>(null)
  const passo = useLoopInView(ref, 2, 2600, 0)
  const reduce = useReducedMotion()
  const barras = SEMANAS[passo]

  return (
    <div ref={ref} className="grid h-full gap-3 @md:grid-cols-[1.4fr_1fr]">
      <Painel>
        <div className="flex items-center justify-between">
          <MockLabel>Faturamento da semana</MockLabel>
          <span className="text-[10.5px] text-[#7d8088]">por dia</span>
        </div>
        <div className="mt-3 flex h-[92px] items-end gap-1.5">
          {barras.map((v, i) => (
            <div key={i} className="flex h-full flex-1 flex-col justify-end gap-1">
              <motion.div
                className={cn('w-full origin-bottom rounded-t-[4px]', i === 5 ? 'bg-gold' : 'bg-white/[0.14]')}
                style={{ height: '100%' }}
                initial={false}
                animate={{ scaleY: v }}
                transition={{ duration: reduce ? 0 : 0.9, ease: EASE }}
              />
              <span className="text-center text-[9px] text-[#6f727a]">{DIAS[i]}</span>
            </div>
          ))}
        </div>
      </Painel>
      <Painel className="hidden flex-col justify-between gap-3 @md:flex">
        <div>
          <MockLabel>Caixa de hoje</MockLabel>
          <div className="mt-1.5 text-[18px] font-semibold text-[#f3eedf]">R$ 1.240,00</div>
        </div>
        <div className="space-y-1 text-[11px] text-[#a9abb1]">
          <div className="flex justify-between">
            <span>Dinheiro</span>
            <span className="tabular-nums">R$ 310,00</span>
          </div>
          <div className="flex justify-between">
            <span>PIX</span>
            <span className="tabular-nums">R$ 650,00</span>
          </div>
          <div className="flex justify-between">
            <span>Cartão</span>
            <span className="tabular-nums">R$ 280,00</span>
          </div>
        </div>
      </Painel>
    </div>
  )
}

function VisualSite() {
  const reduce = useReducedMotion()
  return (
    <div className="h-full overflow-hidden rounded-xl border border-white/[0.07] bg-[#0c0d10]">
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
        <span className="size-2 rounded-full bg-white/10" aria-hidden />
        <div className="relative min-w-0 flex-1 overflow-hidden rounded bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-[#a9abb1]">
          <motion.span
            className="block origin-left truncate"
            initial={reduce ? false : { clipPath: 'inset(0 100% 0 0)' }}
            whileInView={{ clipPath: 'inset(0 0% 0 0)' }}
            viewport={{ once: true }}
            transition={{ duration: 1.2, ease: 'easeInOut', delay: 0.2 }}
          >
            {ENDERECO_EXEMPLO}
          </motion.span>
        </div>
      </div>
      <div className="p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-display text-[16px] text-[#f3eedf]">Sua Barbearia</div>
            <div className="text-[10.5px] text-[#8b8e96]">Rua das Flores, 120 · aberto até 20h</div>
          </div>
          <span className="rounded-lg bg-gold px-2.5 py-1.5 text-[11px] font-semibold text-[#171409]">Agendar</span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1.5 text-[10.5px]">
          {[
            ['Corte', 'R$ 45'],
            ['Barba', 'R$ 35'],
            ['Corte + barba', 'R$ 70'],
          ].map(([s, p]) => (
            <div key={s} className="rounded-lg bg-white/[0.03] px-2 py-1.5">
              <div className="truncate text-[#d4d3cd]">{s}</div>
              <div className="text-[#8b8e96]">{p}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const ETAPAS_ATIVACAO = ['Criando subdomínio', 'Configurando DNS', 'Aguardando certificado HTTPS', 'Ativa']

function VisualAdmin() {
  const ref = useRef<HTMLDivElement>(null)
  const passo = useLoopInView(ref, 4, 1500, 3)
  const ativa = passo === 3

  const barbearias = [
    { nome: 'Barbearia do Centro', plano: 'Pro', status: 'Ativa', tom: 'green' as const },
    { nome: 'Studio Norte', plano: 'Premium', status: 'Ativa', tom: 'green' as const },
    { nome: 'Corte Fino', plano: 'Pro', status: 'Em teste', tom: 'blue' as const },
  ]

  return (
    <div ref={ref} className="h-full">
      <Painel className="h-full">
        <div className="flex items-center justify-between">
          <MockLabel>Barbearias da plataforma</MockLabel>
          <span className="text-[10.5px] text-[#7d8088]">app.{ENDERECO_EXEMPLO.split('.').slice(1).join('.')}</span>
        </div>
        <ul className="mt-3 divide-y divide-white/[0.05] text-[11.5px]">
          <li className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1 truncate font-medium text-[#f3eedf]">Sua Barbearia</span>
            <span className="hidden w-16 text-[#8b8e96] @sm:block">Pro</span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={passo} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.25 }}>
                {ativa ? (
                  <Pill tom="green" icon={<Check className="size-3" aria-hidden />}>
                    Ativa
                  </Pill>
                ) : (
                  <Pill tom="amber" icon={<Loader2 className="size-3 animate-spin" aria-hidden />}>
                    {ETAPAS_ATIVACAO[passo]}
                  </Pill>
                )}
              </motion.span>
            </AnimatePresence>
          </li>
          {barbearias.map((b) => (
            <li key={b.nome} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1 truncate text-[#c9c8c2]">{b.nome}</span>
              <span className="hidden w-16 text-[#8b8e96] @sm:block">{b.plano}</span>
              <Pill tom={b.tom}>{b.status}</Pill>
            </li>
          ))}
        </ul>
      </Painel>
    </div>
  )
}
