/**
 * Perfis atribuíveis na tela de Configurações — espelha UserController::PERFIS.
 * 'cliente' fica de fora: é o papel da área do cliente, não do painel.
 */
export const PERFIS_STAFF = ['dono', 'gerente', 'barbeiro', 'recepcao'] as const

export type PerfilStaff = (typeof PERFIS_STAFF)[number]

export const PERFIL_STYLE: Record<PerfilStaff, string> = {
  dono: 'bg-gold-soft text-gold',
  gerente: 'bg-blue/12 text-blue',
  barbeiro: 'bg-surface-3 text-muted-foreground',
  recepcao: 'bg-green/12 text-green-soft',
}
