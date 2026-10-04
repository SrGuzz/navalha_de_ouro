import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { useBarbeiros } from '@/features/catalogo/api'
import { useBarbearia } from '@/features/configuracoes/api'
import { MapaLocalizacao, mapsDirectionsUrl } from '@/components/shared/MapaLocalizacao'
import { useAuthStore } from '@/store/auth-store'
import { useAvaliacoesDestaque } from '@/features/avaliacoes/api'
import { initials } from '@/lib/format'
import { avaliacoesSite } from './reviews'
import { useBookingStore } from './store'
import { PlanoCard } from './PlanoCard'
import { ServicoItem } from './ServicoItem'
import { useServicosDaVitrine } from './useServicosDaVitrine'
import { usePlanosDoCliente } from './usePlanosDoCliente'
import { InstallBanner } from '@/pwa/InstallBanner'

const MAX_PLANOS_NA_HOME = 2
/** Na home só os mais agendados; o catálogo completo fica em /servicos. */
const MAX_SERVICOS_NA_HOME = 5

/** "Albert Luis" → "Albert L." (sobrenome abreviado no depoimento). */
function nomeCurto(nome: string): string {
  const partes = nome.trim().split(/\s+/)
  if (partes.length < 2) return partes[0] ?? ''
  return `${partes[0]} ${partes[partes.length - 1][0]}.`
}

export function SitePage() {
  const navigate = useNavigate()
  const { servicos, escolher: escolherServico } = useServicosDaVitrine()
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: barbearia, isError: erroBarbearia } = useBarbearia()
  const cliente = useAuthStore((s) => s.cliente)
  const { planos, planoAtualId, temAssinaturaAtual, verificandoAssinatura, popularId } = usePlanosDoCliente()
  const { data: destaques = [] } = useAvaliacoesDestaque()
  const reset = useBookingStore((s) => s.reset)

  const endereco = barbearia?.endereco?.trim() ?? ''
  // Identidade da barbearia vem do cadastro; enquanto carrega, um placeholder neutro.
  const nomeBarbearia = barbearia?.nome?.trim() || (erroBarbearia ? 'Barbearia' : '')
  const inicial = (nomeBarbearia.match(/[\p{L}\p{N}]/u)?.[0] ?? '').toUpperCase()
  const servicosDestaque = servicos.slice(0, MAX_SERVICOS_NA_HOME)

  // Na home só uma prévia (plano atual e o mais popular primeiro); a lista
  // completa fica em /planos para a página não crescer com o catálogo.
  const destaquePlanos = [...planos]
    .sort(
      (a, b) =>
        Number(b.id === planoAtualId) - Number(a.id === planoAtualId) ||
        Number(b.id === popularId) - Number(a.id === popularId),
    )
    .slice(0, MAX_PLANOS_NA_HOME)

  // Depoimentos reais (5★ com comentário); se ainda não houver, cai nos de exemplo.
  const depoimentos =
    destaques.length > 0
      ? destaques.map((d) => ({
          nome: nomeCurto(d.nome),
          stars: '★'.repeat(d.estrelas),
          txt: d.comentario,
        }))
      : avaliacoesSite

  function iniciarAgendamento() {
    reset()
    navigate('/agendar')
  }

  return (
    // Cliente logado tem o menu inferior fixo (ClientLayout) — reserva espaço
    // extra para o CTA "Agendar horário" não colar nele.
    <div className={cn('pb-24 md:pb-12', cliente && 'pb-36')}>
      <div className="relative flex h-57.5 items-end bg-[repeating-linear-gradient(135deg,#181613_0_14px,#1d1a15_14px_28px)] md:h-72">
        {cliente ? (
          <button
            onClick={() => navigate('/conta')}
            className="absolute top-4 right-4 z-10 flex items-center md:hidden gap-2 rounded-full border border-gold/50 bg-black/40 py-1 pr-3 pl-1 backdrop-blur-sm hover:border-gold"
          >
            <span className="flex size-8 items-center justify-center rounded-full border-[1.5px] border-gold bg-[#141414] text-[11px] font-bold text-gold">
              {initials(cliente.nome)}
            </span>
            <span className="text-[12.5px] font-semibold text-ink">Minha conta</span>
          </button>
        ) : (
          <button
            onClick={() => navigate('/login')}
            className="absolute top-4 right-4 z-10 rounded-full md:hidden border border-border bg-black/40 px-3.5 py-1.5 text-[12.5px] font-semibold text-foreground/85 backdrop-blur-sm hover:border-gold hover:text-gold"
          >
            Entrar
          </button>
        )}
        <div className="w-full bg-[linear-gradient(transparent,rgba(10,10,10,.92))] px-5 py-4 md:py-6">
          <div className="flex items-center gap-3 md:mx-auto md:max-w-[1132px] md:gap-4">
            <div
              aria-hidden
              className="flex size-13 flex-none items-center justify-center rounded-full border-[1.5px] border-gold bg-[#141414] font-display text-2xl text-gold"
            >
              {inicial}
            </div>
            <div className="min-w-0">
              {nomeBarbearia ? (
                <h1 className="line-clamp-2 font-display text-xl leading-tight tracking-wide break-words text-ink uppercase">{nomeBarbearia}</h1>
              ) : (
                <div className="h-6 w-40 animate-pulse rounded bg-white/10" aria-label="Carregando barbearia" />
              )}
              <div className="mt-0.5 text-xs text-foreground/80">
                <span className="text-gold">★ 4,9</span> (312 avaliações) · Aberto até 20h
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="border-b border-[#222] px-5 py-3.5 text-[12.5px] text-muted-foreground md:px-[max(20px,calc((100%-1132px)/2))]">
        {endereco || 'Endereço não informado'}
        {endereco && (
          <>
            {' · '}
            <a href={mapsDirectionsUrl(endereco)} target="_blank" rel="noopener noreferrer" className="text-gold">
              Como chegar
            </a>
          </>
        )}
      </div>

      {/* Desktop: duas colunas (conteúdo | agendar + localização). Celular: uma coluna, mesma ordem. */}
      <div className="md:mx-auto md:grid md:max-w-[1180px] md:grid-cols-[minmax(0,1fr)_340px] md:items-start md:gap-8 md:px-6 md:pt-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0">
      <div className="p-5 md:px-0 md:pt-0">
        <InstallBanner className="mb-5" />
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <div className="font-display text-[17px] text-ink">Serviços</div>
          {servicos.length > 0 && (
            <button onClick={() => navigate('/servicos')} className="flex-none text-[12.5px] font-semibold text-gold hover:underline">
              Ver todos ›
            </button>
          )}
        </div>
        <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2">
          {servicosDestaque.map((s) => (
            <ServicoItem key={s.id} servico={s} onEscolher={escolherServico} />
          ))}
        </div>
        {servicos.length > servicosDestaque.length && (
          <button
            onClick={() => navigate('/servicos')}
            className="mt-3 w-full rounded-xl border border-dashed border-gold/40 py-2.5 text-[12.5px] font-semibold text-gold hover:bg-gold-soft"
          >
            Ver todos os {servicos.length} serviços
          </button>
        )}
      </div>

      <div className="px-5 pb-5 md:px-0">
        <div className="mb-3 font-display text-[17px] text-ink">Nossa equipe</div>
        <div className="flex gap-2.5 overflow-x-auto pb-1.5 md:flex-wrap md:overflow-visible">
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

      {planos.length > 0 && (
        <div className="px-5 pb-5 md:px-0">
          <div className="flex items-baseline justify-between gap-3">
            <div className="font-display text-[17px] text-ink">Planos de assinatura</div>
            <button onClick={() => navigate('/planos')} className="flex-none text-[12.5px] font-semibold text-gold hover:underline">
              Ver todos ›
            </button>
          </div>
          <div className="mb-3 text-xs text-muted-foreground">Economize e garanta seu horário todo mês.</div>
          <div className="flex flex-col gap-3.5 pt-1 lg:grid lg:grid-cols-2">
            {destaquePlanos.map((p) => (
              <PlanoCard
                key={p.id}
                plano={p}
                atual={p.id === planoAtualId}
                popular={p.id === popularId}
                temAssinaturaAtual={temAssinaturaAtual}
                verificandoAssinatura={verificandoAssinatura}
              />
            ))}
          </div>
          {planos.length > destaquePlanos.length && (
            <button
              onClick={() => navigate('/planos')}
              className="mt-3 w-full rounded-xl border border-dashed border-gold/40 py-2.5 text-[12.5px] font-semibold text-gold hover:bg-gold-soft"
            >
              Ver todos os {planos.length} planos
            </button>
          )}
        </div>
      )}

      <div className="px-5 pb-5 md:px-0">
        <div className="mb-3 font-display text-[17px] text-ink">O que dizem os clientes</div>
        <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2">
          {depoimentos.map((r, i) => (
            <div key={i} className="rounded-xl border border-border bg-surface-2 p-3.5">
              <div className="flex justify-between text-xs">
                <span className="font-semibold">{r.nome}</span>
                <span className="text-gold">{r.stars}</span>
              </div>
              <div className="mt-1.5 text-[12.5px] leading-relaxed text-[#a9a9a4]">{r.txt}</div>
            </div>
          ))}
        </div>
      </div>

      </div>

      <aside className="px-5 pb-7.5 md:sticky md:top-24 md:rounded-2xl md:border md:border-border md:bg-surface-2 md:p-5">
        <div className="mb-5 hidden md:block">
          <div className="font-display text-[19px] text-ink">Reserve seu horário</div>
          <p className="mt-1 text-[12.5px] text-muted-foreground">Escolha serviço, profissional e horário em poucos passos.</p>
          <button
            onClick={iniciarAgendamento}
            className="mt-3.5 w-full rounded-xl bg-gold py-3 text-[14.5px] font-bold text-primary-foreground hover:bg-gold-hover"
          >
            Agendar horário
          </button>
        </div>
        <div className="mb-3 font-display text-[17px] text-ink">Localização e horários</div>
        <MapaLocalizacao endereco={endereco} className="mb-2" />
        {endereco && (
          <div className="mb-3 flex items-center justify-between gap-2 text-[12px]">
            <span className="text-muted-foreground">{endereco}</span>
            <a
              href={mapsDirectionsUrl(endereco)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-none font-semibold text-gold"
            >
              Como chegar ›
            </a>
          </div>
        )}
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
        {!cliente && (
          <button
            onClick={() => navigate('/login')}
            className="mt-4.5 w-full text-center text-[12.5px] text-muted-foreground"
          >
            Já é cliente? <span className="font-semibold text-gold">Entrar na minha conta</span>
          </button>
        )}
      </aside>
      </div>

      <div
        className={cn(
          'fixed left-1/2 z-50 w-full max-w-[430px] -translate-x-1/2 bg-[linear-gradient(transparent,#0f0f0f_30%)] px-4 pt-3 pb-4 md:hidden',
          cliente ? 'bottom-16' : 'bottom-0',
        )}
      >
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
