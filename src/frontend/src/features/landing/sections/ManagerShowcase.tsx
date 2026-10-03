import { useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Download, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ENDERECO_EXEMPLO, MODULOS_GESTOR, type ModuloGestorId } from '../content'
import { EASE } from '../hooks'
import { Reveal } from '../Reveal'
import { MockAvatar, MockLabel, MockWindow, Pill, type Tom } from '../components/mock'
import { SectionHeading } from './SectionHeading'

/**
 * Painel do gestor em destaque. Escolher um módulo (mouse, foco ou toque)
 * acende a área correspondente da tela e apaga o resto — mostra onde cada
 * informação mora sem precisar de tour.
 */
export function ManagerShowcase() {
  const [destaque, setDestaque] = useState<ModuloGestorId | null>(null)
  const modulo = MODULOS_GESTOR.find((m) => m.id === destaque)

  return (
    <section aria-labelledby="gestor-titulo" className="relative px-4 py-24 sm:px-8 lg:py-32">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/[0.1] to-transparent" />
      <div className="mx-auto max-w-[1240px]">
        <Reveal>
          <SectionHeading
            id="gestor-titulo"
            eyebrow="Para quem administra"
            titulo="A barbearia inteira em uma tela."
            texto="Agenda, dinheiro, clientes e equipe no mesmo painel. Abra pela manhã e saiba como o dia vai ser."
          />
        </Reveal>

        <Reveal delay={0.05} className="mt-10">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Destacar parte do painel">
            {MODULOS_GESTOR.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={destaque === m.id}
                onClick={() => setDestaque((atual) => (atual === m.id ? null : m.id))}
                onMouseEnter={() => setDestaque(m.id)}
                onFocus={() => setDestaque(m.id)}
                className={cn(
                  'min-h-10 rounded-full border px-4 text-[13.5px] font-medium transition-colors duration-200',
                  destaque === m.id
                    ? 'border-gold bg-gold/[0.12] text-[#f3dc8e]'
                    : 'border-white/[0.1] text-[#a3a5ab] hover:border-white/25 hover:text-[#eeece6]',
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <p aria-live="polite" className="mt-4 min-h-[1.6em] text-[15px] text-[#c9c8c2]">
            {modulo ? (
              <>
                <span className="font-semibold text-[#f3eedf]">{modulo.label}:</span> {modulo.texto}
              </>
            ) : (
              <span className="text-[#7d8088]">Escolha um item acima para ver onde ele aparece no painel.</span>
            )}
          </p>
        </Reveal>

        <Reveal delay={0.1} className="mt-6">
          <div role="img" aria-label="Exemplo do painel do gestor com faturamento, ocupação, clientes, assinaturas, agenda do dia, equipe e relatórios.">
            <MockWindow url={`${ENDERECO_EXEMPLO}/admin`}>
              <PainelGestor destaque={destaque} />
            </MockWindow>
          </div>
          <p className="mt-4 text-center text-[11.5px] text-[#6f727a]">Tela ilustrativa, com dados de exemplo.</p>
        </Reveal>
      </div>
    </section>
  )
}

function Regiao({
  ids,
  destaque,
  className,
  children,
}: {
  ids: ModuloGestorId[]
  destaque: ModuloGestorId | null
  className?: string
  children: ReactNode
}) {
  const aceso = destaque !== null && ids.includes(destaque)
  const apagado = destaque !== null && !aceso
  return (
    <div
      className={cn(
        'rounded-xl border bg-white/[0.02] p-3.5 transition-[opacity,border-color,box-shadow] duration-300',
        aceso ? 'border-gold/70 shadow-[0_0_0_3px_rgba(201,162,39,0.15),0_0_40px_-10px_rgba(201,162,39,0.45)]' : 'border-white/[0.06]',
        apagado && 'opacity-30',
        className,
      )}
    >
      {children}
    </div>
  )
}

const AGENDA_DIA: { hora: string; cliente: string; servico: string; quem: string; tom: Tom; status: string }[] = [
  { hora: '09:00', cliente: 'Lucas Andrade', servico: 'Corte + barba', quem: 'Rafael', tom: 'green', status: 'Concluído' },
  { hora: '10:30', cliente: 'Gabriel Souza', servico: 'Corte', quem: 'Thiago', tom: 'blue', status: 'Em atendimento' },
  { hora: '11:00', cliente: 'Pedro Martins', servico: 'Corte', quem: 'Rafael', tom: 'gold', status: 'Confirmado' },
  { hora: '11:30', cliente: 'Mateus Lima', servico: 'Barba', quem: 'Bruno', tom: 'amber', status: 'Aguardando PIX' },
]

const OCUPACAO = [0.4, 0.75, 0.9, 0.55, 0.35, 0.6, 0.85, 1, 0.95, 0.7, 0.45]

const EQUIPE = [
  { nome: 'Rafael', atend: 46, comissao: 'R$ 2.410' },
  { nome: 'Thiago', atend: 39, comissao: 'R$ 2.060' },
  { nome: 'Bruno', atend: 27, comissao: 'R$ 1.380' },
]

function PainelGestor({ destaque }: { destaque: ModuloGestorId | null }) {
  const reduce = useReducedMotion()

  return (
    <div className="grid gap-3 p-3.5 sm:p-5 lg:grid-cols-12">
      <div className="grid grid-cols-2 gap-3 lg:col-span-12 lg:grid-cols-4">
        <Regiao ids={['faturamento']} destaque={destaque}>
          <MockLabel>Faturamento hoje</MockLabel>
          <div className="mt-1.5 text-[20px] font-semibold text-[#f3eedf]">R$ 1.840</div>
          <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-[#7fcaa3]">
            <TrendingUp className="size-3" aria-hidden /> caixa + online
          </div>
        </Regiao>
        <Regiao ids={['ocupacao']} destaque={destaque}>
          <MockLabel>Ocupação</MockLabel>
          <div className="mt-1.5 text-[20px] font-semibold text-[#f3eedf]">78%</div>
          <div className="mt-0.5 text-[10.5px] text-[#7d8088]">da agenda de hoje</div>
        </Regiao>
        <Regiao ids={['clientes']} destaque={destaque}>
          <MockLabel>Clientes no mês</MockLabel>
          <div className="mt-1.5 text-[20px] font-semibold text-[#f3eedf]">18 novos</div>
          <div className="mt-0.5 text-[10.5px] text-[#7d8088]">112 voltaram · 9 sumidos</div>
        </Regiao>
        <Regiao ids={['assinaturas']} destaque={destaque}>
          <MockLabel>Assinaturas</MockLabel>
          <div className="mt-1.5 text-[20px] font-semibold text-[#f3eedf]">64 ativas</div>
          <div className="mt-0.5 text-[10.5px] text-[#7d8088]">R$ 6.336 por mês</div>
        </Regiao>
      </div>

      <Regiao ids={['agenda']} destaque={destaque} className="lg:col-span-7">
        <div className="flex items-center justify-between">
          <MockLabel>Agenda do dia</MockLabel>
          <span className="text-[10.5px] text-[#7d8088]">23 horários</span>
        </div>
        <ul className="mt-2.5 divide-y divide-white/[0.05]">
          {AGENDA_DIA.map((a) => (
            <li key={a.hora} className="flex items-center gap-3 py-2 text-[12px]">
              <span className="w-10 text-[#8b8e96] tabular-nums">{a.hora}</span>
              <MockAvatar nome={a.cliente} className="hidden sm:flex" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[#e4e2dc]">{a.cliente}</div>
                <div className="truncate text-[10.5px] text-[#7d8088]">
                  {a.servico} · {a.quem}
                </div>
              </div>
              <Pill tom={a.tom}>{a.status}</Pill>
            </li>
          ))}
        </ul>
      </Regiao>

      <Regiao ids={['ocupacao']} destaque={destaque} className="lg:col-span-5">
        <div className="flex items-center justify-between">
          <MockLabel>Ocupação por hora</MockLabel>
          <span className="text-[10.5px] text-[#7d8088]">09h – 19h</span>
        </div>
        <div className="mt-3 flex h-[132px] items-end gap-1.5">
          {OCUPACAO.map((v, i) => (
            <div key={i} className="flex h-full flex-1 items-end">
              {reduce ? (
                <div className={cn(BARRA_OCUPACAO, v >= 0.9 ? 'bg-gold' : 'bg-white/[0.14]')} style={{ transform: `scaleY(${v})` }} />
              ) : (
                <motion.div
                  className={cn(BARRA_OCUPACAO, v >= 0.9 ? 'bg-gold' : 'bg-white/[0.14]')}
                  initial={{ scaleY: 0 }}
                  whileInView={{ scaleY: v }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.8, ease: EASE, delay: i * 0.04 }}
                />
              )}
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-[9.5px] text-[#6f727a]">
          <span>09h</span>
          <span>14h</span>
          <span>19h</span>
        </div>
      </Regiao>

      <Regiao ids={['equipe']} destaque={destaque} className="lg:col-span-7">
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 gap-y-2 text-[12px]">
          <MockLabel>Equipe · mês</MockLabel>
          <MockLabel className="text-right">Atend.</MockLabel>
          <MockLabel className="text-right">Comissão</MockLabel>
          {EQUIPE.map((p) => (
            <div key={p.nome} className="contents">
              <div className="flex items-center gap-2 text-[#e4e2dc]">
                <MockAvatar nome={p.nome} className="size-6 text-[9px]" />
                {p.nome}
              </div>
              <div className="self-center text-right text-[#c9c8c2] tabular-nums">{p.atend}</div>
              <div className="self-center text-right text-[#c9c8c2] tabular-nums">{p.comissao}</div>
            </div>
          ))}
        </div>
      </Regiao>

      <Regiao ids={['relatorios', 'faturamento']} destaque={destaque} className="lg:col-span-5">
        <MockLabel>Relatórios</MockLabel>
        <ul className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11.5px]">
          {['Faturamento', 'Comissões', 'Ocupação', 'Clientes'].map((r) => (
            <li key={r} className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-2 text-[#d4d3cd]">
              {r}
              <Download className="size-3 text-[#7d8088]" aria-hidden />
            </li>
          ))}
        </ul>
      </Regiao>
    </div>
  )
}

const BARRA_OCUPACAO = 'h-full w-full origin-bottom rounded-t-[4px]'
