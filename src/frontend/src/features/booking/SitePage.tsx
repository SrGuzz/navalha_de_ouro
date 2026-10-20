import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, MapPin, Star } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useBarbeiros } from '@/features/catalogo/api'
import { useBarbearia } from '@/features/configuracoes/api'
import { MapaLocalizacao, mapsDirectionsUrl } from '@/components/shared/MapaLocalizacao'
import { enderecoDoMapa } from '@/lib/endereco'
import { useAuthStore } from '@/store/auth-store'
import { useAvaliacoesDestaque } from '@/features/avaliacoes/api'
import { formatNota, initials } from '@/lib/format'
import { notaGeral, resumoHorarios, statusFuncionamento } from './funcionamento'
import { useBookingStore } from './store'
import { PlanoCard } from './PlanoCard'
import { ServicoItem } from './ServicoItem'
import { useServicosDaVitrine } from './useServicosDaVitrine'
import { usePlanosDoCliente } from './usePlanosDoCliente'
import { InstallBanner } from '@/pwa/InstallBanner'
import { EmPreparacao } from './EmPreparacao'
import { tituloDaVitrine, useTituloDaPagina } from '@/lib/seo'
import { ConteudoDoAvatar } from '@/components/shared/FotoAvatar'
import { QueryError } from '@/components/shared/QueryError'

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
  const { planos, planoAtualId, temAssinaturaAtual, verificandoAssinatura, popularId, planoDeRede, impedePlanoLocal, erroRede, refetchRede } = usePlanosDoCliente()
  const { data: destaques = [] } = useAvaliacoesDestaque()
  const reset = useBookingStore((s) => s.reset)

  const endereco = barbearia?.endereco?.trim() ?? ''
  // Mapa e rota usam o endereço sem o complemento (localiza melhor).
  const enderecoMapa = enderecoDoMapa(barbearia)
  const pontoMapa = barbearia?.localizacao ?? null
  // Identidade da barbearia vem do cadastro; enquanto carrega, um placeholder neutro.
  const nomeBarbearia = barbearia?.nome?.trim() || (erroBarbearia ? 'Barbearia' : '')
  useTituloDaPagina(barbearia?.nome?.trim() ? tituloDaVitrine({ nome: barbearia.nome.trim(), enderecoDetalhado: barbearia.enderecoDetalhado }) : null)
  const inicial = (nomeBarbearia.match(/[\p{L}\p{N}]/u)?.[0] ?? '').toUpperCase()
  const servicosDestaque = servicos.slice(0, MAX_SERVICOS_NA_HOME)
  // Status, quadro de horários e nota vêm do cadastro (nada fixo no código).
  const status = statusFuncionamento(barbearia?.horarios)
  const horarios = resumoHorarios(barbearia?.horarios)
  const nota = notaGeral(barbeiros)

  // Na home só uma prévia (plano atual e o mais popular primeiro); a lista
  // completa fica em /planos para a página não crescer com o catálogo.
  const destaquePlanos = [...planos]
    .sort(
      (a, b) =>
        Number(b.id === planoAtualId) - Number(a.id === planoAtualId) ||
        Number(b.id === popularId) - Number(a.id === popularId),
    )
    .slice(0, MAX_PLANOS_NA_HOME)

  // Só depoimentos reais (5★ com comentário); sem nenhum, a seção não aparece.
  const depoimentos = destaques.map((d) => ({
    nome: nomeCurto(d.nome),
    stars: '★'.repeat(d.estrelas),
    txt: d.comentario,
  }))

  // Barbearia ainda sem serviço, profissional ou horário: nada de vitrine vazia.
  if (barbearia && barbearia.pronto === false) {
    return <EmPreparacao nome={nomeBarbearia} />
  }

  function iniciarAgendamento() {
    reset()
    navigate('/agendar')
  }

  return (
    // Cliente logado tem o menu inferior fixo (ClientLayout) — reserva espaço
    // extra para o CTA "Agendar horário" não colar nele.
    <div className={cn('pb-24 md:pb-12', cliente && 'pb-36')}>
      <section
        aria-label={nomeBarbearia || 'Barbearia'}
        className="relative flex h-57.5 items-end overflow-hidden bg-[repeating-linear-gradient(135deg,var(--hero-a)_0_14px,var(--hero-b)_14px_28px)] md:h-auto md:items-center"
      >
        {/* Brilho dourado e monograma gigante de fundo (só decoração, no desktop). */}
        <div aria-hidden className="pointer-events-none absolute inset-0 hidden bg-[radial-gradient(55%_90%_at_85%_40%,color-mix(in_srgb,var(--gold)_16%,transparent),transparent_70%)] md:block" />
        <motion.div
          aria-hidden
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
          className="pointer-events-none absolute top-1/2 right-[max(24px,calc((100%-1180px)/2+24px))] hidden size-80 -translate-y-1/2 items-center justify-center rounded-full border border-gold/20 md:flex lg:size-96"
        >
          <span className="absolute inset-6 rounded-full border border-gold/10" />
          <span className="font-display text-[180px] leading-none text-gold/15 lg:text-[220px]">{inicial}</span>
        </motion.div>

        {cliente ? (
          <button
            onClick={() => navigate('/conta')}
            className="absolute top-4 right-4 z-10 flex items-center md:hidden gap-2 rounded-full border border-gold/50 bg-scrim py-1 pr-3 pl-1 backdrop-blur-sm hover:border-gold"
          >
            <span className="flex size-8 items-center justify-center overflow-hidden rounded-full border-[1.5px] border-gold bg-surface-1 text-[11px] font-bold text-gold">
              <ConteudoDoAvatar fotoUrl={cliente.fotoUrl}>{initials(cliente.nome)}</ConteudoDoAvatar>
            </span>
            <span className="text-[12.5px] font-semibold text-ink">Minha conta</span>
          </button>
        ) : (
          <button
            onClick={() => navigate('/login')}
            className="absolute top-4 right-4 z-10 rounded-full md:hidden border border-border bg-scrim px-3.5 py-1.5 text-[12.5px] font-semibold text-foreground/85 backdrop-blur-sm hover:border-gold hover:text-gold"
          >
            Entrar
          </button>
        )}

        {/* Celular: monograma + nome (aqui não há barra superior). */}
        <div className="w-full bg-[linear-gradient(transparent,color-mix(in_srgb,var(--site-surface)_92%,transparent))] px-5 py-4 md:hidden">
          <div className="flex items-center gap-3">
            <div
              aria-hidden
              className="flex size-13 flex-none items-center justify-center rounded-full border-[1.5px] border-gold bg-surface-1 font-display text-2xl text-gold"
            >
              {inicial}
            </div>
            <div className="min-w-0">
              {nomeBarbearia ? (
                <h1 className="line-clamp-2 font-display text-xl leading-tight tracking-wide break-words text-ink uppercase">{nomeBarbearia}</h1>
              ) : (
                <div className="h-6 w-40 animate-pulse rounded bg-highlight" aria-label="Carregando barbearia" />
              )}
              <ResumoDaCasa status={status} nota={nota} className="mt-0.5 text-xs" />
            </div>
          </div>
        </div>

        {/* Desktop: abertura com nome em destaque, status, endereço e chamadas. */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className="relative mx-auto hidden w-full max-w-[1180px] px-6 py-16 md:block lg:py-20"
        >
          <div className="max-w-[620px]">
            {status && (
              <span
                className={cn(
                  'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-medium',
                  status.aberto ? 'border-green/40 bg-green/10 text-green' : 'border-border bg-scrim-soft text-muted-foreground',
                )}
              >
                <span className="relative flex size-2">
                  {status.aberto && <span className="absolute inline-flex size-full animate-ping rounded-full bg-green opacity-60 motion-reduce:hidden" />}
                  <span className={cn('relative inline-flex size-2 rounded-full', status.aberto ? 'bg-green' : 'bg-muted-2')} />
                </span>
                {status.texto}
              </span>
            )}
            {nomeBarbearia ? (
              <h1 className="mt-4 font-display text-[44px] leading-[1.05] tracking-wide text-ink uppercase lg:text-[54px]">
                {nomeBarbearia}
              </h1>
            ) : (
              <div className="mt-4 h-12 w-96 animate-pulse rounded bg-highlight" aria-label="Carregando barbearia" />
            )}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px] text-foreground/80">
              {nota && (
                <span className="inline-flex items-center gap-1.5">
                  <Star className="size-4 fill-gold text-gold" />
                  <b className="font-semibold text-ink">{nota.nota.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</b>
                  <span className="text-muted-foreground">({nota.total} avaliações)</span>
                </span>
              )}
              {endereco && (
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <MapPin className="size-4 flex-none text-gold" />
                  <span className="truncate">{endereco}</span>
                  <a href={mapsDirectionsUrl(enderecoMapa, pontoMapa)} target="_blank" rel="noopener noreferrer" className="flex-none font-semibold text-gold hover:underline">
                    Como chegar
                  </a>
                </span>
              )}
            </div>
            <div className="mt-7 flex flex-wrap gap-3">
              <button
                onClick={iniciarAgendamento}
                className="group inline-flex items-center gap-2 rounded-xl bg-gold px-6 py-3 text-[14.5px] font-bold text-primary-foreground shadow-[0_10px_30px_-10px_color-mix(in_srgb,var(--gold)_60%,transparent)] transition hover:bg-gold-hover"
              >
                Agendar horário
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </button>
              <Link to="/servicos" className="inline-flex items-center rounded-xl border border-border bg-scrim-soft px-6 py-3 text-[14.5px] font-semibold text-foreground/90 backdrop-blur-sm transition hover:border-gold hover:text-gold">
                Ver serviços
              </Link>
            </div>
          </div>
        </motion.div>
      </section>
      <div className="border-b border-site-line px-5 py-3.5 text-[12.5px] text-muted-foreground md:hidden">
        {endereco || 'Endereço não informado'}
        {endereco && (
          <>
            {' · '}
            <a href={mapsDirectionsUrl(enderecoMapa, pontoMapa)} target="_blank" rel="noopener noreferrer" className="text-gold">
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
            <Link to="/servicos" className="flex-none text-[12.5px] font-semibold text-gold hover:underline">
              Ver todos ›
            </Link>
          )}
        </div>
        <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2">
          {servicosDestaque.map((s) => (
            <ServicoItem key={s.id} servico={s} onEscolher={escolherServico} />
          ))}
        </div>
        {servicos.length > servicosDestaque.length && (
          <Link to="/servicos" className="mt-3 w-full rounded-xl border border-dashed border-gold/40 py-2.5 text-[12.5px] font-semibold text-gold hover:bg-gold-soft block text-center">
            Ver todos os {servicos.length} serviços
          </Link>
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
                <ConteudoDoAvatar fotoUrl={b.fotoUrl}>{b.iniciais}</ConteudoDoAvatar>
              </div>
              <div className="text-[12.5px] font-semibold">{b.nome}</div>
              <div className="mt-0.5 text-[10.5px] text-gold">★ {formatNota(b.notaMedia)}</div>
              <div className="mt-0.5 text-[10px] leading-tight text-muted-2">{b.especialidades}</div>
            </div>
          ))}
        </div>
      </div>

      {planos.length > 0 && (
        <div className="px-5 pb-5 md:px-0">
          <div className="flex items-baseline justify-between gap-3">
            <div className="font-display text-[17px] text-ink">Planos de assinatura</div>
            <Link to="/planos" className="flex-none text-[12.5px] font-semibold text-gold hover:underline">
              Ver todos ›
            </Link>
          </div>
          <div className="mb-3 text-xs text-muted-foreground">Economize e garanta seu horário todo mês.</div>
          {erroRede && <QueryError error={erroRede} onRetry={() => refetchRede()} />}
          <div className="flex flex-col gap-3.5 pt-1 lg:grid lg:auto-rows-fr lg:grid-cols-2">
            {destaquePlanos.map((p) => (
              <PlanoCard
                key={p.id}
                plano={p}
                atual={p.id === planoAtualId}
                popular={p.id === popularId}
                temAssinaturaAtual={temAssinaturaAtual}
                verificandoAssinatura={verificandoAssinatura}
                planoDeRede={planoDeRede}
                impedePlanoLocal={impedePlanoLocal}
              />
            ))}
          </div>
          {planos.length > destaquePlanos.length && (
            <Link to="/planos" className="mt-3 w-full rounded-xl border border-dashed border-gold/40 py-2.5 text-[12.5px] font-semibold text-gold hover:bg-gold-soft block text-center">
              Ver todos os {planos.length} planos
            </Link>
          )}
        </div>
      )}

      {depoimentos.length > 0 && (
      <div className="px-5 pb-5 md:px-0">
        <div className="mb-3 font-display text-[17px] text-ink">O que dizem os clientes</div>
        <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2">
          {depoimentos.map((r, i) => (
            <div key={i} className="rounded-xl border border-border bg-surface-2 p-3.5">
              <div className="flex justify-between text-xs">
                <span className="font-semibold">{r.nome}</span>
                <span className="text-gold">{r.stars}</span>
              </div>
              <div className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">{r.txt}</div>
            </div>
          ))}
        </div>
      </div>
      )}

      </div>

      <aside className="px-5 pb-7.5 md:sticky md:top-24 md:rounded-2xl md:border md:border-border md:bg-surface-2 md:p-5">
        <div className="mb-3 font-display text-[17px] text-ink">Localização e horários</div>
        <MapaLocalizacao endereco={enderecoMapa} ponto={pontoMapa} className="mb-2" />
        {endereco && (
          <div className="mb-3 flex items-center justify-between gap-2 text-[12px]">
            <span className="text-muted-foreground">{endereco}</span>
            <a
              href={mapsDirectionsUrl(enderecoMapa, pontoMapa)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-none font-semibold text-gold"
            >
              Como chegar ›
            </a>
          </div>
        )}
        {horarios.length > 0 && (
          <div className="flex flex-col gap-1.5 text-[12.5px]">
            {horarios.map((linha) => (
              <div key={linha.dias} className="flex justify-between gap-3">
                <span className="text-muted-foreground">{linha.dias}</span>
                {linha.horario ? <span>{linha.horario}</span> : <span className="text-red-soft">Fechado</span>}
              </div>
            ))}
          </div>
        )}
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
          'fixed left-1/2 z-50 w-full max-w-[430px] -translate-x-1/2 bg-[linear-gradient(transparent,var(--site-surface)_30%)] px-4 pt-3 pb-4 md:hidden',
          cliente ? 'bottom-16' : 'bottom-0',
        )}
      >
        <button
          onClick={iniciarAgendamento}
          className="w-full rounded-xl bg-gold py-3.5 text-[15px] font-bold text-primary-foreground shadow-[0_8px_30px_color-mix(in_srgb,var(--gold)_25%,transparent)] hover:bg-gold-hover"
        >
          Agendar horário
        </button>
      </div>
    </div>
  )
}

/** "★ 4,9 (312 avaliações) · Aberto agora · fecha às 20h" — só com o que existir. */
function ResumoDaCasa({
  status,
  nota,
  className,
}: {
  status: ReturnType<typeof statusFuncionamento>
  nota: ReturnType<typeof notaGeral>
  className?: string
}) {
  if (!status && !nota) return null
  return (
    <div className={cn('text-foreground/80', className)}>
      {nota && (
        <>
          <span className="text-gold">★ {nota.nota.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</span> ({nota.total} avaliações)
        </>
      )}
      {nota && status && ' · '}
      {status && <span className={status.aberto ? 'text-green' : undefined}>{status.texto}</span>}
    </div>
  )
}
