import { useBarbeiros } from '@/features/catalogo/api'
import type { ProfessionalRule } from '@/types/domain'
import { resumirRegraProfissionais } from './professional-rules'

export function ProfessionalRuleSummary({ rule }: { rule: ProfessionalRule }) {
  const { data: profissionais = [], isLoading, isError } = useBarbeiros()
  return (
    <div className="mt-1 break-words text-xs leading-relaxed text-muted-foreground">
      {isLoading
        ? 'Este benefício tem regras de profissionais. Carregando detalhes…'
        : isError
          ? 'Este benefício tem regras de profissionais. Consulte os detalhes com a barbearia antes de assinar.'
          : resumirRegraProfissionais(rule, profissionais)}
      <span className="mt-1 block">
        Benefícios com regras de profissionais não podem ser usados em outras unidades nesta versão.
      </span>
    </div>
  )
}
