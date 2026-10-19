import type { ProfessionalRule } from '@/types/domain'

export const ANY_PROFESSIONAL: ProfessionalRule = {
  mode: 'any',
  barberIds: [],
  groups: [],
}

export function professionalRuleIssue(
  rule: ProfessionalRule | undefined,
  quantidade: number | 'ilimitado',
): string | null {
  if (!rule || rule.mode === 'any') return null
  if (rule.mode === 'selected') return rule.barberIds.length ? null : 'Escolha pelo menos um profissional.'
  if (quantidade === 'ilimitado') return 'Cotas por profissional precisam de uma quantidade finita por ciclo.'
  if (!rule.groups.length) return 'Adicione pelo menos um grupo de profissionais.'
  const usados = new Set<string>()
  for (const group of rule.groups) {
    if (!group.barberIds.length) return 'Escolha os profissionais de cada grupo.'
    if (!Number.isInteger(group.limit) || group.limit < 1 || group.limit > quantidade)
      return 'Cada cota deve ser um inteiro de 1 até o total por ciclo.'
    for (const id of group.barberIds) {
      if (usados.has(id)) return 'Um profissional não pode estar em mais de um grupo.'
      usados.add(id)
    }
  }
  if (rule.mode === 'separate' && rule.groups.reduce((total, group) => total + group.limit, 0) !== quantidade)
    return 'A soma das cotas reservadas deve ser igual ao total por ciclo.'
  return null
}

export function resumirRegraProfissionais(
  rule: ProfessionalRule | undefined,
  profissionais: { id: string; nome: string }[],
): string {
  const nomes = (ids: string[]) =>
    ids.map((id) => profissionais.find((p) => p.id === id)?.nome ?? 'Profissional indisponível').join(' / ')
  if (!rule || rule.mode === 'any') return 'Com qualquer profissional ativo.'
  if (rule.mode === 'selected') return `Somente com ${nomes(rule.barberIds)}.`
  const grupos = rule.groups
    .map((group) => `${nomes(group.barberIds)}: ${rule.mode === 'flexible' ? 'até ' : ''}${group.limit}`)
    .join('; ')
  return rule.mode === 'flexible'
    ? `${grupos}. Os demais profissionais podem usar todo o saldo, respeitando o total por ciclo.`
    : `Cotas reservadas por ciclo — ${grupos}. Profissionais do mesmo grupo compartilham a cota.`
}
