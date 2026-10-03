import { useCallback, useSyncExternalStore } from 'react'

/** Media query reativa (sem listener de resize). Sem matchMedia (testes), false. */
export function useMediaQuery(query: string): boolean {
  const assinar = useCallback(
    (avisar: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
      const mql = window.matchMedia(query)
      mql.addEventListener?.('change', avisar)
      return () => mql.removeEventListener?.('change', avisar)
    },
    [query],
  )
  return useSyncExternalStore(
    assinar,
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    () => false,
  )
}

/** Celular: abaixo do breakpoint `md` do Tailwind (768px). */
export const MOBILE_QUERY = '(max-width: 767px)'

export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_QUERY)
}
