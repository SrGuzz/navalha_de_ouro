import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useEffect } from 'react'
import {
  ArrowUpRight,
  Blocks,
  Check,
  Code2,
  MessageCircleMore,
  Scissors,
  ShieldCheck,
  Sparkles,
  Workflow,
} from 'lucide-react'
import { platformUrl } from '@/lib/domain'

const CONTACT = 'mailto:contato@awcode.com.br'

const capabilities = [
  {
    Icon: Code2,
    title: 'Produtos digitais',
    description: 'Criamos plataformas web completas, da experiência do cliente à operação administrativa.',
  },
  {
    Icon: Workflow,
    title: 'Automação de processos',
    description: 'Conectamos pagamentos, comunicação e rotinas para reduzir trabalho manual e erros.',
  },
  {
    Icon: Blocks,
    title: 'Integrações confiáveis',
    description: 'Unimos sistemas e provedores com segurança, rastreabilidade e capacidade de evolução.',
  },
]

const principles = [
  'Produto simples para quem usa',
  'Operação mensurável para quem administra',
  'Arquitetura preparada para crescer',
  'Segurança desde a primeira entrega',
]

const steps = [
  { number: '01', title: 'Entender', text: 'Mapeamos o negócio, os gargalos e o resultado que realmente precisa mudar.' },
  { number: '02', title: 'Construir', text: 'Transformamos a estratégia em uma experiência clara, integrada e testável.' },
  { number: '03', title: 'Evoluir', text: 'Acompanhamos o uso real e melhoramos o produto com dados e aprendizado contínuo.' },
]

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={`${compact ? 'size-8 text-[11px]' : 'size-10 text-[13px]'} flex items-center justify-center rounded-xl border border-gold/60 bg-gold/[0.08] font-bold tracking-[-0.08em] text-gold`}
      >
        AW
      </div>
      <span className={`${compact ? 'text-[15px]' : 'text-[18px]'} font-semibold tracking-[0.18em] text-[#f0ede4]`}>
        AW CODE
      </span>
    </div>
  )
}

function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      className="inline-flex items-center justify-center gap-2 rounded-xl bg-gold px-5 py-3 text-sm font-semibold text-[#171409] transition hover:bg-gold-hover"
    >
      {children}
      <ArrowUpRight className="size-4" />
    </a>
  )
}

function Section({ id, children, className = '' }: { id?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={`border-b border-white/[0.07] px-5 py-16 sm:px-8 lg:px-16 lg:py-24 ${className}`}>
      <div className="mx-auto max-w-[1180px]">{children}</div>
    </section>
  )
}

export function LandingPage() {
  const platformLogin = platformUrl('/platform/login')
  const startUrl = platformUrl('/cadastrar-barbearia')

  useEffect(() => {
    document.title = 'AW Code — Produtos digitais para operações reais'
  }, [])

  return (
    <div className="min-h-screen bg-[#0b0c0e] text-[#ebeae6]">
      <header className="sticky top-0 z-50 border-b border-white/[0.07] bg-[#0b0c0e]/90 px-5 py-4 backdrop-blur sm:px-8 lg:px-16">
        <div className="mx-auto flex max-w-[1180px] items-center gap-8">
          <BrandMark compact />
          <nav className="hidden flex-1 items-center gap-7 text-sm text-[#92959d] md:flex">
            <a href="#empresa" className="transition hover:text-white">Empresa</a>
            <a href="#solucoes" className="transition hover:text-white">Soluções</a>
            <a href="#produto" className="transition hover:text-white">Produtos</a>
            <a href="#processo" className="transition hover:text-white">Como trabalhamos</a>
          </nav>
          <a href={platformLogin} className="ml-auto text-sm text-[#b5b6ba] transition hover:text-gold">
            Acessar plataforma
          </a>
        </div>
      </header>

      <Section id="empresa" className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_35%,rgba(201,162,39,0.13),transparent_34%)]" />
        <div className="relative grid items-center gap-12 lg:grid-cols-[1.08fr_.92fr] lg:gap-20">
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            <div className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/[0.06] px-3 py-1.5 text-[11px] font-semibold tracking-[0.16em] text-gold uppercase">
              <Sparkles className="size-3.5" /> Tecnologia aplicada ao negócio
            </div>
            <h1 className="mt-6 max-w-[720px] font-display text-4xl leading-[1.08] text-[#f5f1e7] sm:text-5xl lg:text-[62px]">
              Software que tira operações do improviso.
            </h1>
            <p className="mt-6 max-w-[630px] text-[17px] leading-relaxed text-[#a6a8ad]">
              A AW Code cria produtos digitais e automações para empresas de serviços. Transformamos processos dispersos em experiências simples para clientes, equipes e gestores.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <PrimaryLink href="#solucoes">Conhecer a AW Code</PrimaryLink>
              <a href={CONTACT} className="inline-flex items-center justify-center rounded-xl border border-white/[0.13] px-5 py-3 text-sm font-semibold text-[#d6d6d2] transition hover:border-gold/60 hover:text-gold">
                Falar com a gente
              </a>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.55, delay: 0.08 }}
            className="relative rounded-3xl border border-white/[0.09] bg-[#121316] p-7 shadow-[0_30px_90px_rgba(0,0,0,.45)] sm:p-9"
          >
            <div className="absolute right-7 top-7 size-2 rounded-full bg-gold shadow-[0_0_22px_5px_rgba(201,162,39,.3)]" />
            <div className="text-xs font-semibold tracking-[0.16em] text-[#777a82] uppercase">Nosso ponto de partida</div>
            <div className="mt-5 font-display text-3xl leading-tight text-[#f0ede4]">Tecnologia só faz sentido quando melhora a operação.</div>
            <div className="mt-7 space-y-3">
              {principles.map((principle) => (
                <div key={principle} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5 text-sm text-[#c7c8c5]">
                  <Check className="size-4 flex-none text-gold" />
                  {principle}
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      </Section>

      <Section id="solucoes" className="bg-[#0e0f11]">
        <div className="max-w-[690px]">
          <div className="text-xs font-semibold tracking-[0.16em] text-gold uppercase">O que fazemos</div>
          <h2 className="mt-4 font-display text-3xl leading-tight text-[#f2eee5] sm:text-[42px]">
            Da ideia ao produto em produção.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-[#96989e]">
            Estratégia, experiência e engenharia trabalhando juntas para entregar sistemas úteis hoje e sustentáveis amanhã.
          </p>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {capabilities.map(({ Icon, title, description }) => (
            <article key={title} className="rounded-2xl border border-white/[0.08] bg-[#141518] p-6">
              <div className="flex size-11 items-center justify-center rounded-xl border border-gold/25 bg-gold/[0.07]">
                <Icon className="size-5 text-gold" strokeWidth={1.7} />
              </div>
              <h3 className="mt-5 text-lg font-semibold text-[#ece8de]">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#8f9299]">{description}</p>
            </article>
          ))}
        </div>
      </Section>

      <Section id="produto">
        <div className="grid items-center gap-12 lg:grid-cols-[.9fr_1.1fr] lg:gap-20">
          <div className="rounded-3xl border border-gold/30 bg-[linear-gradient(145deg,rgba(201,162,39,.10),rgba(255,255,255,.02))] p-7 sm:p-9">
            <div className="flex items-center gap-3">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-gold text-[#18150a]">
                <Scissors className="size-6" />
              </div>
              <div>
                <div className="text-xs font-semibold tracking-[0.14em] text-gold uppercase">Produto AW Code</div>
                <div className="mt-1 font-display text-2xl text-[#f3eee2]">Navalha de Ouro</div>
              </div>
            </div>
            <p className="mt-6 text-[15px] leading-relaxed text-[#aaa9a4]">
              Plataforma de gestão para barbearias que reúne agenda, caixa, equipe, pagamentos, assinaturas e relacionamento com clientes.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3 text-sm text-[#c7c5be]">
              {['Agenda online', 'Clube de assinaturas', 'Pagamentos', 'Gestão da operação'].map((item) => (
                <div key={item} className="flex items-center gap-2"><Check className="size-4 text-gold" />{item}</div>
              ))}
            </div>
            <a href={startUrl} className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-gold hover:text-gold-hover">
              Conhecer o produto <ArrowUpRight className="size-4" />
            </a>
          </div>

          <div>
            <div className="text-xs font-semibold tracking-[0.16em] text-gold uppercase">Produtos que operam negócios</div>
            <h2 className="mt-4 font-display text-3xl leading-tight text-[#f2eee5] sm:text-[42px]">
              A gente não entrega apenas telas. Entrega uma operação melhor.
            </h2>
            <p className="mt-5 text-base leading-relaxed text-[#96989e]">
              O Navalha de Ouro é o primeiro produto próprio da AW Code: criado para resolver o dia a dia de negócios que precisam atender bem, cobrar com segurança e crescer com controle.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <div className="flex items-center gap-2 rounded-full border border-white/[0.08] px-3.5 py-2 text-xs text-[#adafb4]"><ShieldCheck className="size-4 text-gold" /> Segurança por padrão</div>
              <div className="flex items-center gap-2 rounded-full border border-white/[0.08] px-3.5 py-2 text-xs text-[#adafb4]"><MessageCircleMore className="size-4 text-gold" /> Comunicação integrada</div>
            </div>
          </div>
        </div>
      </Section>

      <Section id="processo" className="bg-[#0e0f11]">
        <div className="text-center">
          <div className="text-xs font-semibold tracking-[0.16em] text-gold uppercase">Como trabalhamos</div>
          <h2 className="mx-auto mt-4 max-w-[680px] font-display text-3xl leading-tight text-[#f2eee5] sm:text-[42px]">
            Clareza antes do código. Evolução depois da entrega.
          </h2>
        </div>
        <div className="mt-11 grid gap-4 md:grid-cols-3">
          {steps.map((step) => (
            <article key={step.number} className="rounded-2xl border border-white/[0.08] bg-[#141518] p-6">
              <div className="font-display text-3xl text-gold">{step.number}</div>
              <h3 className="mt-4 text-lg font-semibold text-[#ece8de]">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#8f9299]">{step.text}</p>
            </article>
          ))}
        </div>
      </Section>

      <section className="px-5 py-20 text-center sm:px-8 lg:px-16 lg:py-24">
        <div className="mx-auto max-w-[860px] rounded-3xl border border-gold/25 bg-[radial-gradient(circle_at_50%_0%,rgba(201,162,39,.14),transparent_55%)] px-6 py-14 sm:px-12">
          <h2 className="font-display text-3xl text-[#f4f0e7] sm:text-[42px]">Tem uma operação que pode funcionar melhor?</h2>
          <p className="mx-auto mt-4 max-w-[570px] text-base leading-relaxed text-[#9d9fa5]">
            Conte o desafio. A AW Code ajuda a transformar processo, produto e tecnologia em uma solução que as pessoas realmente usam.
          </p>
          <div className="mt-7"><PrimaryLink href={CONTACT}>Conversar com a AW Code</PrimaryLink></div>
        </div>
      </section>

      <footer className="border-t border-white/[0.07] px-5 py-7 sm:px-8 lg:px-16">
        <div className="mx-auto flex max-w-[1180px] flex-col items-center gap-5 text-xs text-[#74777e] sm:flex-row">
          <BrandMark compact />
          <span className="sm:ml-2">Produtos digitais para operações reais.</span>
          <div className="flex-1" />
          <Link to="/termos-de-uso" className="transition hover:text-[#b9bbc0]">Termos</Link>
          <Link to="/politica-de-privacidade" className="transition hover:text-[#b9bbc0]">Privacidade</Link>
          <span>© {new Date().getFullYear()} AW Code</span>
        </div>
      </footer>
    </div>
  )
}
