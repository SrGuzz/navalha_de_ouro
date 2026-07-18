import { useNavigate } from 'react-router-dom'
import { useServicos, useBarbeiros, usePlanos } from '@/features/catalogo/api'
import { avaliacoesSite } from './reviews'
import { useBookingStore } from './store'

export function SitePage() {
  const navigate = useNavigate()
  const { data: servicos = [] } = useServicos()
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: planos = [] } = usePlanos()
  const reset = useBookingStore((s) => s.reset)

  function iniciarAgendamento() {
    reset()
    navigate('/agendar')
  }

  return (
    <div className="pb-24">
      <div className="relative flex h-57.5 items-end bg-[repeating-linear-gradient(135deg,#181613_0_14px,#1d1a15_14px_28px)]">
        <div className="w-full bg-[linear-gradient(transparent,rgba(10,10,10,.92))] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-13 flex-none items-center justify-center rounded-full border-[1.5px] border-gold bg-[#141414] font-display text-2xl text-gold">
              N
            </div>
            <div>
              <div className="font-display text-xl tracking-wide text-ink">NAVALHA DE OURO</div>
              <div className="mt-0.5 text-xs text-foreground/80">
                <span className="text-gold">★ 4,9</span> (312 avaliações) · Aberto até 20h
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="border-b border-[#222] px-5 py-3.5 text-[12.5px] text-muted-foreground">
        Rua dos Pinheiros, 742 — Pinheiros, São Paulo · <span className="text-gold">Como chegar</span>
      </div>

      <div className="p-5">
        <div className="mb-3 font-display text-[17px] text-ink">Serviços</div>
        <div className="flex flex-col gap-2">
          {servicos
            .filter((s) => s.ativo)
            .map((s) => (
              <button
                key={s.id}
                onClick={iniciarAgendamento}
                className="flex items-center gap-3 rounded-xl border border-border bg-surface-2 p-3.5 text-left hover:border-[#3a3a3a]"
              >
                <div className="flex-1">
                  <div className="text-sm font-semibold">
                    {s.nome}{' '}
                    {s.tipo === 'combo' && (
                      <span className="rounded-full bg-gold-soft px-1.5 py-0.5 text-[10px] font-semibold text-gold">
                        COMBO
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-muted-foreground">{s.duracaoMin} min</div>
                </div>
                <div className="text-sm font-bold text-ink-gold">R$ {s.preco}</div>
                <div className="text-muted-2">›</div>
              </button>
            ))}
        </div>
      </div>

      <div className="px-5 pb-5">
        <div className="mb-3 font-display text-[17px] text-ink">Nossa equipe</div>
        <div className="flex gap-2.5 overflow-x-auto pb-1.5">
          {barbeiros.map((b) => (
            <div key={b.id} className="w-29.5 flex-none rounded-xl border border-border bg-surface-2 p-3.5 text-center">
              <div
                className="mx-auto mb-2 flex size-12 items-center justify-center rounded-full border-[1.5px] bg-surface-3 text-sm font-bold"
                style={{ borderColor: b.cor, color: b.cor }}
              >
                {b.iniciais}
              </div>
              <div className="text-[12.5px] font-semibold">{b.nome}</div>
              <div className="mt-0.5 text-[10.5px] text-gold">★ {b.notaMedia}</div>
              <div className="mt-0.5 text-[10px] leading-tight text-muted-2">{b.especialidades}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="px-5 pb-5">
        <div className="font-display text-[17px] text-ink">Planos de assinatura</div>
        <div className="mb-3 text-xs text-muted-foreground">Economize e garanta seu horário todo mês.</div>
        <div className="flex flex-col gap-2.5">
          {planos.map((p, i) => {
            const popular = i === 1
            return (
              <div
                key={p.id}
                className={`relative rounded-xl border p-4 ${popular ? 'border-gold/50 bg-gold-soft' : 'border-border bg-surface-2'}`}
              >
                {popular && (
                  <div className="absolute -top-2.5 right-3.5 rounded-full bg-gold px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-primary-foreground">
                    MAIS POPULAR
                  </div>
                )}
                <div className="flex items-baseline justify-between">
                  <div className="text-sm font-bold text-ink-gold">{p.nome}</div>
                  <div>
                    <span className="text-lg font-bold text-ink">R$ {p.precoMensal}</span>
                    <span className="text-[11.5px] text-muted-foreground">/mês</span>
                  </div>
                </div>
                <div className="my-2 text-[12.5px] leading-relaxed text-foreground/80">
                  {p.servicosIncluidos.map((i) => `${i.quantidade}× ${i.servicoNome}`).join(' · ')}
                </div>
                <button
                  onClick={() => navigate(`/assinar/${p.id}`)}
                  className={`w-full rounded-lg py-2 text-sm font-semibold ${
                    popular
                      ? 'bg-gold text-primary-foreground hover:bg-gold-hover'
                      : 'border border-[#3a3a3a] text-foreground/85 hover:border-gold hover:text-gold'
                  }`}
                >
                  Assinar
                </button>
              </div>
            )
          })}
        </div>
      </div>

      <div className="px-5 pb-5">
        <div className="mb-3 font-display text-[17px] text-ink">O que dizem os clientes</div>
        <div className="flex flex-col gap-2">
          {avaliacoesSite.map((r) => (
            <div key={r.nome} className="rounded-xl border border-border bg-surface-2 p-3.5">
              <div className="flex justify-between text-xs">
                <span className="font-semibold">{r.nome}</span>
                <span className="text-gold">{r.stars}</span>
              </div>
              <div className="mt-1.5 text-[12.5px] leading-relaxed text-[#a9a9a4]">{r.txt}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="px-5 pb-7.5">
        <div className="mb-3 font-display text-[17px] text-ink">Localização e horários</div>
        <div className="mb-3 flex h-30 items-center justify-center rounded-xl border border-border bg-[repeating-linear-gradient(45deg,#171717_0_10px,#1c1c1c_10px_20px)] font-mono text-[10px] text-[#5d574a]">
          [ mapa — Rua dos Pinheiros, 742 ]
        </div>
        <div className="flex flex-col gap-1.5 text-[12.5px]">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Ter – Sex</span>
            <span>8h — 20h</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Sábado</span>
            <span>8h — 18h</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Dom / Seg</span>
            <span className="text-red-soft">Fechado</span>
          </div>
        </div>
        <button onClick={() => navigate('/conta')} className="mt-4.5 w-full text-center text-[12.5px] text-muted-foreground">
          Já é cliente? <span className="font-semibold text-gold">Entrar na minha conta</span>
        </button>
      </div>

      <div className="fixed bottom-0 left-1/2 z-50 w-full max-w-[430px] -translate-x-1/2 bg-[linear-gradient(transparent,#0f0f0f_30%)] px-4 pt-3 pb-4">
        <button
          onClick={iniciarAgendamento}
          className="w-full rounded-xl bg-gold py-3.5 text-[15px] font-bold text-primary-foreground shadow-[0_8px_30px_rgba(201,162,39,.25)] hover:bg-gold-hover"
        >
          Agendar horário
        </button>
      </div>
    </div>
  )
}
