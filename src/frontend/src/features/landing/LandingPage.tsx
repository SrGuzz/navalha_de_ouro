import { lazy, Suspense, useEffect } from 'react'
import { MotionConfig } from 'framer-motion'
import { platformUrl } from '@/lib/domain'
import { TITULO_DA_PAGINA } from './content'
import { Hero } from './components/Hero'
import { LandingHeader } from './components/LandingHeader'
import { PillarsTicker } from './components/PillarsTicker'
import { LandingFooter } from './sections/LandingFooter'
// Fontes da marca (só a landing as usa: o navegador só baixa onde aparecem).
import '@fontsource-variable/geist'
import '@fontsource/space-grotesk/700.css'
import './landing.css'

const BelowFold = lazy(() => import('./sections/BelowFold'))

/**
 * Site institucional da AW Code (domínio raiz e www). O app.<domínio> abre o
 * painel da plataforma e os demais subdomínios, o site de cada barbearia — essa
 * escolha é do router (RootRoute) e não muda aqui.
 *
 * A primeira dobra (cabeçalho, hero, pilares) e o rodapé vão no bundle
 * principal; o resto da página é carregado sob demanda.
 */
export function LandingPage() {
  // Dono de barbearia entra pelo endereço da barbearia; /entrar o leva até lá.
  const loginUrl = platformUrl('/entrar')
  const startUrl = platformUrl('/cadastrar-barbearia')

  useEffect(() => {
    document.title = TITULO_DA_PAGINA
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      <div className="lp-root relative min-h-screen overflow-x-clip bg-[#08090b] font-sans text-[#eeece6] antialiased">
        <a
          href="#conteudo"
          className="sr-only z-[60] rounded-lg bg-gold px-4 py-2 text-sm font-semibold text-[#171409] focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Pular para o conteúdo
        </a>
        <LandingHeader loginUrl={loginUrl} startUrl={startUrl} />
        <main id="conteudo" tabIndex={-1} className="outline-none">
          <Hero startUrl={startUrl} />
          <PillarsTicker />
          <Suspense fallback={<div className="min-h-screen" aria-hidden />}>
            <BelowFold startUrl={startUrl} />
          </Suspense>
        </main>
        <LandingFooter loginUrl={loginUrl} startUrl={startUrl} />
      </div>
    </MotionConfig>
  )
}
