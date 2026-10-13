import { useQuery } from '@tanstack/react-query'
import { Check, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fetchPlans, type OnboardingPlan } from '@/features/onboarding/api'
import { formatBRL } from '@/lib/format'
import { CONTATO_HREF, franquiaWhatsapp, limiteClientes, RECURSOS_DO_PLANO } from '../content'
import { CtaLink } from '../components/CtaLink'
import { Reveal, Stagger, StaggerItem } from '../Reveal'
import { SectionHeading } from './SectionHeading'

const PERIODO: Record<string, string> = { monthly: '/mês', yearly: '/ano' }

/**
 * Planos vêm do mesmo endpoint público do cadastro (/api/onboarding/plans) —
 * nenhum preço fica fixo no código. Sem resposta da API, a seção vira uma
 * chamada para conhecer os planos no cadastro.
 */
export function PlansSection({ startUrl }: { startUrl: string }) {
  const { data: planos, isPending, isError } = useQuery({
    queryKey: ['onboarding', 'plans'],
    queryFn: fetchPlans,
    staleTime: 5 * 60_000,
    retry: 1,
  })

  const temPlanos = !!planos && planos.length > 0

  return (
    <section id="planos" tabIndex={-1} aria-labelledby="planos-titulo" className="relative scroll-mt-16 px-4 py-24 outline-none sm:px-8 lg:py-32">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/[0.1] to-transparent" />
      <div className="mx-auto max-w-[1240px]">
        <SectionHeading
          id="planos-titulo"
          eyebrow="Planos"
          titulo="Um plano para cada fase da barbearia."
          texto="Valores sempre atualizados. Você escolhe o plano durante o cadastro."
          centro
        />

        {isPending && (
          <div className="mt-14 grid gap-4 md:grid-cols-3" aria-busy="true" aria-label="Carregando planos">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[380px] animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.02]" />
            ))}
          </div>
        )}

        {temPlanos && (
          <Stagger className="mx-auto mt-14 grid max-w-[1100px] gap-4 md:grid-cols-2 lg:grid-cols-3">
            {planos.map((plano) => (
              <StaggerItem key={plano.id}>
                <CardPlano plano={plano} startUrl={startUrl} />
              </StaggerItem>
            ))}
          </Stagger>
        )}

        {!isPending && (isError || !temPlanos) && (
          <Reveal className="mx-auto mt-14 max-w-[720px]">
            <div className="rounded-3xl border border-white/[0.08] bg-[#0f1013] p-8 text-center">
              <p className="text-[16px] leading-relaxed text-[#c9c8c2]">
                Os planos e valores atualizados aparecem no cadastro, antes de qualquer cobrança.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <CtaLink href={startUrl} seta>
                  Conhecer os planos
                </CtaLink>
                <CtaLink href={CONTATO_HREF} variante="secundario">
                  Falar com a AW Code
                </CtaLink>
              </div>
            </div>
          </Reveal>
        )}
      </div>
    </section>
  )
}

function CardPlano({ plano, startUrl }: { plano: OnboardingPlan; startUrl: string }) {
  // Sob consulta: o valor é combinado com cada empresa (a API nem envia o preço).
  const sobConsulta = plano.priceOnRequest || plano.preco === null
  const preco = Number(plano.preco)
  const gratis = !sobConsulta && (!Number.isFinite(preco) || preco <= 0)
  const destaque = !!plano.popular
  const itens = [
    plano.maxBarbers === null
      ? 'Profissionais ilimitados'
      : plano.maxBarbers === 1
        ? '1 profissional'
        : `Até ${plano.maxBarbers} profissionais`,
    plano.maxUsers === null
      ? 'Acessos ao painel ilimitados'
      : plano.maxUsers === 1
        ? '1 acesso ao painel'
        : `Até ${plano.maxUsers} acessos ao painel`,
    limiteClientes(plano.maxClients),
    franquiaWhatsapp(plano.maxWhatsappMessages),
    ...plano.features.map((f) => RECURSOS_DO_PLANO[f]),
  ].filter((f): f is string => !!f)

  return (
    <article
      className={cn(
        'relative flex h-full flex-col rounded-3xl border p-6 transition-colors duration-300 sm:p-7',
        destaque
          ? 'border-gold/60 bg-[radial-gradient(120%_70%_at_50%_0%,rgba(201,162,39,0.16),transparent_60%),linear-gradient(180deg,#16150f,#0e0e0c)] shadow-[0_0_0_1px_rgba(201,162,39,0.15),0_30px_80px_-30px_rgba(201,162,39,0.45)] lg:-translate-y-3'
          : 'border-white/[0.08] bg-[linear-gradient(180deg,#121317,#0d0e11)] hover:border-gold/40',
      )}
    >
      {destaque && (
        <span className="absolute -top-3.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-gold px-3.5 py-1 text-[11.5px] font-bold tracking-wide whitespace-nowrap text-[#1a1406] uppercase shadow-[0_8px_20px_-6px_rgba(201,162,39,0.7)]">
          <Sparkles className="size-3.5" aria-hidden />
          Mais popular
        </span>
      )}
      <h3 className="text-[18px] font-semibold text-[#f1eee6]">{plano.nome}</h3>
      <div className="mt-4 flex items-baseline gap-1">
        <span className="font-display text-[2.4rem] leading-none text-[#f5f1e6]">
          {sobConsulta ? 'Sob consulta' : gratis ? 'Grátis' : formatBRL(preco)}
        </span>
        {!gratis && !sobConsulta && <span className="text-[14px] text-[#8b8e96]">{PERIODO[plano.billingInterval] ?? ''}</span>}
      </div>
      <p className="mt-2 min-h-[1.5em] text-[13px] text-[#e3c25a]">
        {sobConsulta
          ? 'Valor combinado com a sua empresa'
          : plano.trialDays > 0
            ? `${plano.trialDays} dias de teste grátis`
            : ''}
      </p>
      <ul className="mt-5 flex-1 space-y-2.5 border-t border-white/[0.06] pt-5">
        {itens.map((item) => (
          <li key={item} className="flex items-start gap-2.5 text-[14px] text-[#c9c8c2]">
            <Check className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
      {sobConsulta ? (
        <CtaLink href={CONTATO_HREF} variante="secundario" className="mt-7 w-full">
          Falar com nossa equipe
        </CtaLink>
      ) : (
        <CtaLink href={startUrl} variante={destaque ? 'primario' : 'secundario'} seta={destaque} className="mt-7 w-full">
          Começar com o {plano.nome}
        </CtaLink>
      )}
    </article>
  )
}
