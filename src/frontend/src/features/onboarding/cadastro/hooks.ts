import { useEffect, useState } from 'react'
import { useAnimationControls } from 'framer-motion'

/**
 * Balança o elemento quando `tremor` muda e há erro — sem remontar o filho
 * (remontar o input tiraria o foco de quem está digitando).
 */
export function useTremor(tremor: number, ativo: boolean) {
  const controles = useAnimationControls()
  useEffect(() => {
    if (tremor > 0 && ativo) void controles.start({ x: [0, -7, 7, -5, 5, -2, 0], transition: { duration: 0.4 } })
    // Só reage a novas tentativas, não a cada mudança de erro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tremor])
  return controles
}

/** Contagem regressiva em segundos (para "Reenviar em 0:42"). */
export function useContagem(segundosIniciais: number, inicio: number | null) {
  const [agora, setAgora] = useState(() => Date.now())
  const restante = inicio === null ? 0 : Math.max(0, Math.ceil(segundosIniciais - Math.max(0, agora - inicio) / 1000))
  useEffect(() => {
    if (inicio === null || restante <= 0) return
    const id = window.setInterval(() => setAgora(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [inicio, restante])
  return restante
}
