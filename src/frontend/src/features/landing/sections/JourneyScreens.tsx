import type { ReactNode } from 'react'
import { CalendarDays, Check, ChevronLeft, CreditCard, MapPin, QrCode, Repeat, Scissors, Store } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { EtapaJornadaId } from '../content'
import { MockAvatar, Pill } from '../components/mock'

/** Telas do celular na jornada do cliente (ilustrativas). */

const DESCRICOES_JORNADA: Record<EtapaJornadaId, string> = {
  encontra: 'Site da barbearia no celular, com endereço, serviços e o botão de agendar.',
  servico: 'Lista de serviços com preço e duração, Corte + barba selecionado, e a escolha do profissional.',
  horario: 'Calendário com o sábado selecionado e o horário das 15:00 escolhido entre os livres.',
  pagamento: 'Opções de pagamento: PIX selecionado, cartão ou pagar na barbearia.',
  lembrete: 'Mensagem de lembrete do horário recebida no WhatsApp.',
  conta: 'Conta do cliente com o próximo agendamento, opções de reagendar ou cancelar e o uso do plano.',
}

function Topo({ titulo, voltar = true }: { titulo: string; voltar?: boolean }) {
  return (
    <div className="flex items-center gap-2 px-4 pt-11 pb-3">
      {voltar && <ChevronLeft className="size-4 text-[#8b8e96]" aria-hidden />}
      <div className="text-[14px] font-semibold text-[#f3eedf]">{titulo}</div>
    </div>
  )
}

function Botao({ children }: { children: ReactNode }) {
  return <div className="rounded-xl bg-gold py-2.5 text-center text-[12.5px] font-semibold text-[#171409]">{children}</div>
}

export function JourneyScreen({ id }: { id: EtapaJornadaId }) {
  return (
    <div role="img" aria-label={DESCRICOES_JORNADA[id]} className="h-full">
      <Tela id={id} />
    </div>
  )
}

function Tela({ id }: { id: EtapaJornadaId }) {
  switch (id) {
    case 'encontra':
      return (
        <div className="flex h-full flex-col">
          <div className="relative h-[190px] bg-[radial-gradient(circle_at_30%_20%,rgba(201,162,39,0.35),transparent_60%),linear-gradient(160deg,#2a2416,#121315)]">
            <div className="absolute inset-x-4 bottom-4">
              <span className="flex size-10 items-center justify-center rounded-xl border border-gold/40 bg-black/40 text-gold">
                <Scissors className="size-5" aria-hidden />
              </span>
              <div className="mt-2 font-display text-[20px] text-[#f5f1e6]">Sua Barbearia</div>
              <div className="flex items-center gap-1 text-[11px] text-[#c9c8c2]">
                <MapPin className="size-3" aria-hidden /> Rua das Flores, 120
              </div>
            </div>
          </div>
          <div className="flex-1 space-y-3 p-4">
            <Botao>Agendar horário</Botao>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-xl border border-white/[0.07] p-2.5">
                <Store className="size-3.5 text-gold" aria-hidden />
                <div className="mt-1.5 text-[#e4e2dc]">Serviços</div>
                <div className="text-[#7d8088]">desde R$ 35</div>
              </div>
              <div className="rounded-xl border border-white/[0.07] p-2.5">
                <Repeat className="size-3.5 text-gold" aria-hidden />
                <div className="mt-1.5 text-[#e4e2dc]">Planos</div>
                <div className="text-[#7d8088]">assine e economize</div>
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] p-2.5 text-[11px] text-[#a9abb1]">
              <div className="text-[#e4e2dc]">Aberto hoje</div>
              09:00 – 20:00
            </div>
          </div>
        </div>
      )
    case 'servico':
      return (
        <div>
          <Topo titulo="Escolha o serviço" />
          <ul className="space-y-2 px-4">
            {[
              ['Corte', '40 min', 'R$ 45'],
              ['Barba', '30 min', 'R$ 35'],
              ['Corte + barba', '1h', 'R$ 70'],
              ['Pigmentação', '45 min', 'R$ 60'],
            ].map(([nome, dur, preco]) => {
              const sel = nome === 'Corte + barba'
              return (
                <li
                  key={nome}
                  className={cn(
                    'flex items-center gap-2 rounded-xl border p-2.5 text-[12px]',
                    sel ? 'border-gold bg-gold/[0.08]' : 'border-white/[0.07]',
                  )}
                >
                  <div className="flex-1">
                    <div className="text-[#ecebe6]">{nome}</div>
                    <div className="text-[10.5px] text-[#7d8088]">{dur}</div>
                  </div>
                  <span className="text-[#d4d3cd]">{preco}</span>
                  {sel && <Check className="size-4 text-gold" aria-hidden />}
                </li>
              )
            })}
          </ul>
          <div className="mt-4 px-4 text-[11px] font-semibold tracking-[0.1em] text-[#7d8088] uppercase">Profissional</div>
          <div className="mt-2 flex gap-3 px-4">
            {['Rafael', 'Thiago', 'Bruno'].map((n) => (
              <div key={n} className="flex flex-col items-center gap-1 text-[10.5px]">
                <MockAvatar nome={n} className={cn('size-11 text-[12px]', n === 'Thiago' && 'border-gold ring-2 ring-gold/40')} />
                <span className={n === 'Thiago' ? 'text-gold' : 'text-[#a9abb1]'}>{n}</span>
              </div>
            ))}
          </div>
        </div>
      )
    case 'horario':
      return (
        <div className="flex h-full flex-col">
          <Topo titulo="Escolha o horário" />
          <div className="flex gap-1.5 px-4">
            {[
              ['Sex', '12'],
              ['Sáb', '13'],
              ['Dom', '14'],
              ['Seg', '15'],
            ].map(([d, n]) => (
              <div
                key={n}
                className={cn(
                  'flex-1 rounded-xl border py-2 text-center',
                  n === '13' ? 'border-gold bg-gold text-[#171409]' : 'border-white/[0.07] text-[#c9c8c2]',
                  n === '14' && 'opacity-40',
                )}
              >
                <div className="text-[10px]">{d}</div>
                <div className="text-[14px] font-semibold">{n}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-1.5 px-4 text-[11.5px]">
            {['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'].map((h) => {
              const ocupado = ['10:00', '13:00', '17:00'].includes(h)
              const sel = h === '15:00'
              return (
                <span
                  key={h}
                  className={cn(
                    'rounded-lg border py-2 text-center',
                    sel && 'border-gold bg-gold/[0.12] font-semibold text-[#f0e4bc]',
                    ocupado && 'border-transparent text-[#55585f] line-through',
                    !sel && !ocupado && 'border-white/[0.07] text-[#c9c8c2]',
                  )}
                >
                  {h}
                </span>
              )
            })}
          </div>
          <div className="mt-auto space-y-2 border-t border-white/[0.06] p-4">
            <div className="text-[11px] text-[#a9abb1]">Corte + barba · sáb, 15:00 · Thiago</div>
            <Botao>Continuar</Botao>
          </div>
        </div>
      )
    case 'pagamento':
      return (
        <div className="flex h-full flex-col">
          <Topo titulo="Pagamento" />
          <div className="space-y-2 px-4">
            {[
              { Icon: QrCode, nome: 'PIX', nota: 'Aprovação na hora', sel: true },
              { Icon: CreditCard, nome: 'Cartão de crédito', nota: 'Pague pelo celular', sel: false },
              { Icon: Store, nome: 'Pagar na barbearia', nota: 'No dia do atendimento', sel: false },
            ].map(({ Icon, nome, nota, sel }) => (
              <div
                key={nome}
                className={cn('flex items-center gap-3 rounded-xl border p-3', sel ? 'border-gold bg-gold/[0.08]' : 'border-white/[0.07]')}
              >
                <Icon className={cn('size-4', sel ? 'text-gold' : 'text-[#8b8e96]')} aria-hidden />
                <div className="flex-1">
                  <div className="text-[12px] text-[#ecebe6]">{nome}</div>
                  <div className="text-[10.5px] text-[#7d8088]">{nota}</div>
                </div>
                <span className={cn('size-4 rounded-full border', sel ? 'border-[5px] border-gold' : 'border-white/20')} aria-hidden />
              </div>
            ))}
          </div>
          <div className="mt-auto space-y-2 border-t border-white/[0.06] p-4">
            <div className="flex justify-between text-[12px]">
              <span className="text-[#a9abb1]">Total</span>
              <span className="font-semibold text-[#f3eedf]">R$ 70,00</span>
            </div>
            <Botao>Pagar com PIX</Botao>
          </div>
        </div>
      )
    case 'lembrete':
      return (
        <div className="flex h-full flex-col bg-[#0b141a]">
          <div className="flex items-center gap-2.5 bg-[#1f2c33] px-4 pt-11 pb-3">
            <span className="flex size-8 items-center justify-center rounded-full bg-gold/20 text-gold">
              <Scissors className="size-4" aria-hidden />
            </span>
            <div>
              <div className="text-[12.5px] font-semibold text-[#e9edef]">Sua Barbearia</div>
              <div className="text-[10px] text-[#8696a0]">conta comercial</div>
            </div>
          </div>
          <div className="flex-1 space-y-2 p-3">
            <div className="mx-auto w-fit rounded-md bg-[#1f2c33] px-2 py-0.5 text-[9.5px] text-[#8696a0]">SEXTA-FEIRA</div>
            <div className="max-w-[88%] rounded-xl rounded-tl-sm bg-[#1f2c33] px-3 py-2 text-[12px] leading-snug text-[#e9edef]">
              Oi, Lucas! Passando para lembrar do seu horário amanhã, sábado, às 15:00 com o Thiago (Corte + barba).
              <div className="mt-1 text-right text-[9.5px] text-[#8696a0]">09:00</div>
            </div>
            <div className="max-w-[88%] rounded-xl rounded-tl-sm bg-[#1f2c33] px-3 py-2 text-[12px] leading-snug text-[#e9edef]">
              Precisa remarcar? É só acessar sua conta no site da barbearia.
              <div className="mt-1 text-right text-[9.5px] text-[#8696a0]">09:00</div>
            </div>
            <div className="ml-auto max-w-[60%] rounded-xl rounded-tr-sm bg-[#005c4b] px-3 py-2 text-[12px] text-[#e9edef]">
              Fechado, até amanhã!
              <div className="mt-1 text-right text-[9.5px] text-[#a8d8bf]">09:04</div>
            </div>
          </div>
        </div>
      )
    case 'conta':
      return (
        <div>
          <Topo titulo="Minha conta" voltar={false} />
          <div className="space-y-3 px-4">
            <div className="rounded-xl border border-white/[0.07] p-3">
              <div className="flex items-center justify-between">
                <div className="text-[10.5px] font-semibold tracking-[0.1em] text-[#7d8088] uppercase">Próximo horário</div>
                <Pill tom="gold">Confirmado</Pill>
              </div>
              <div className="mt-2 flex items-center gap-2 text-[12.5px] text-[#ecebe6]">
                <CalendarDays className="size-4 text-gold" aria-hidden /> Sáb, 13 · 15:00
              </div>
              <div className="text-[11px] text-[#8b8e96]">Corte + barba com Thiago</div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-center text-[11.5px]">
                <span className="rounded-lg border border-white/[0.1] py-1.5 text-[#e4e2dc]">Reagendar</span>
                <span className="rounded-lg border border-white/[0.1] py-1.5 text-[#a9abb1]">Cancelar</span>
              </div>
            </div>
            <div className="rounded-xl border border-gold/30 bg-gold/[0.06] p-3">
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#f3eedf]">
                <Repeat className="size-3.5 text-gold" aria-hidden /> Clube Mensal
              </div>
              <div className="mt-1 text-[11px] text-[#a9abb1]">2 de 4 cortes usados neste mês</div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                <div className="h-full w-1/2 rounded-full bg-gold" />
              </div>
              <div className="mt-2 text-[10.5px] text-[#7d8088]">Renova automaticamente no cartão</div>
            </div>
          </div>
        </div>
      )
  }
}
