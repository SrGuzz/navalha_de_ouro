import { useEffect } from 'react'
import { CustomerJourney } from './CustomerJourney'
import { FaqSection } from './FaqSection'
import { FeaturesGrid } from './FeaturesGrid'
import { FinalCta } from './FinalCta'
import { HowItWorks } from './HowItWorks'
import { ManagerShowcase } from './ManagerShowcase'
import { PlansSection } from './PlansSection'
import { ScrollStory } from './ScrollStory'

/**
 * Tudo abaixo da primeira dobra, num chunk próprio (carregado logo depois do
 * hero). Assim o painel das barbearias e da plataforma — que usam o mesmo
 * bundle — não baixam as telas ilustrativas da landing.
 */
export default function BelowFold({ startUrl }: { startUrl: string }) {
  // Quem chega por um link com âncora (#planos) só encontra a seção depois que
  // este chunk monta: rola até ela agora.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (id && id !== 'topo') document.getElementById(id)?.scrollIntoView()
  }, [])

  return (
    <>
      <ScrollStory />
      <FeaturesGrid />
      <CustomerJourney />
      <ManagerShowcase />
      <HowItWorks />
      <PlansSection startUrl={startUrl} />
      <FaqSection />
      <FinalCta startUrl={startUrl} />
    </>
  )
}
