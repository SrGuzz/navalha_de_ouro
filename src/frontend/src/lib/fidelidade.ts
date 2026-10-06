import type { Barbearia, FidelidadeConfig } from '@/types/domain'

/** Padrão anterior à configuração: programa ligado, cartão de 10 selos. */
export const FIDELIDADE_PADRAO: FidelidadeConfig = { ativa: true, meta: 10 }

/** Configuração de fidelidade da barbearia (com o padrão enquanto carrega). */
export function fidelidadeDa(barbearia: Barbearia | null | undefined): FidelidadeConfig {
  return barbearia?.fidelidade ?? FIDELIDADE_PADRAO
}

/**
 * O cartão deve aparecer? Só depois de a configuração chegar — evita mostrar e
 * logo esconder quando a barbearia desligou o programa.
 */
export function mostrarCartao(barbearia: Barbearia | null | undefined): boolean {
  return !!barbearia && fidelidadeDa(barbearia).ativa
}

/** Selos exibidos no cartão: nunca passa da meta (se a meta foi reduzida). */
export function selosNoCartao(selos: number, meta: number): number {
  return Math.max(0, Math.min(selos, meta))
}
