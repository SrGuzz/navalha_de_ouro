import { useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from 'react'
import { useInView, useReducedMotion } from 'framer-motion'

/**
 * Peças de animação da landing. Regra geral: o conteúdo nunca depende da
 * animação para aparecer — com `prefers-reduced-motion` os componentes
 * renderizam direto no estado final, e as animações só disparam quando o
 * elemento entra na viewport.
 */

export const EASE = [0.22, 1, 0.36, 1] as const

function subscribeMedia(query: string) {
  return (onChange: () => void) => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
    const mql = window.matchMedia(query)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }
}

/** Media query reativa (sem listener de resize). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useMemo(() => subscribeMedia(query), [query])
  return useSyncExternalStore(
    subscribe,
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    () => false,
  )
}

/** Mouse/trackpad de verdade: efeitos de ponteiro ficam desligados no touch. */
export function useFinePointer(): boolean {
  return useMediaQuery('(hover: hover) and (pointer: fine)')
}

/** Movimento "rico" (perspectiva, ponteiro, parallax) só com animação liberada. */
export function useRichMotion(minWidth = 1024): boolean {
  const reduce = useReducedMotion()
  const wide = useMediaQuery(`(min-width: ${minWidth}px)`)
  return !reduce && wide
}

/**
 * Percorre `length` estados em loop enquanto o elemento está visível. Fora da
 * tela o intervalo para; com animação reduzida fica parado em `finalIndex`
 * (o estado que melhor explica o recurso).
 */
export function useLoopInView(
  ref: RefObject<Element | null>,
  length: number,
  intervalMs: number,
  finalIndex = length - 1,
): number {
  const reduce = useReducedMotion()
  const inView = useInView(ref, { margin: '-15% 0px -15% 0px' })
  const [index, setIndex] = useState(0)
  const running = inView && !reduce

  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setIndex((i) => (i + 1) % length), intervalMs)
    return () => window.clearInterval(id)
  }, [running, length, intervalMs])

  return reduce ? finalIndex : index
}
