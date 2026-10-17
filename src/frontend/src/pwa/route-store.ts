import { useSyncExternalStore } from 'react'

/**
 * Caminho atual para componentes globais (aviso de atualização) que ficam fora
 * do RouterProvider. O main.tsx alimenta via router.subscribe.
 */

let atual = typeof window !== 'undefined' ? window.location.pathname : '/'
const ouvintes = new Set<() => void>()

export function setCurrentPath(pathname: string): void {
  if (pathname === atual) return
  atual = pathname
  ouvintes.forEach((ouvinte) => ouvinte())
}

function assinar(ouvinte: () => void) {
  ouvintes.add(ouvinte)
  return () => ouvintes.delete(ouvinte)
}

export function useCurrentPath(): string {
  return useSyncExternalStore(assinar, () => atual, () => '/')
}

/**
 * Fluxos em que recarregar perderia o que a pessoa está fazendo: agendamento,
 * PIX, cartão, checkout, cadastros, login e edição da conta. Neles o aviso de
 * nova versão espera a pessoa sair.
 */
const FLUXOS = [
  '/admin/rede',
  '/agendar',
  '/assinar',
  '/conta',
  '/cadastrar',
  '/cadastrar-barbearia',
  '/cadastro',
  '/login',
  '/admin/login',
  '/platform/login',
  '/entrar',
  '/recuperar-senha',
  '/admin/recuperar-senha',
  '/redefinir-senha',
]

export function isTransactionalPath(pathname: string): boolean {
  return FLUXOS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}
